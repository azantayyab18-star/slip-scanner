import { useCallback, useEffect, useState } from 'react';
import { getReceipt, listReceipts, type ListFilter, type ReceiptSummary } from '@/db/receipts';
import type { Receipt } from '@/domain/types';
import { useApp } from './AppState';

interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/**
 * Runs `load` whenever `requestKey` changes and keeps the last result.
 * `loading` is derived (the settled key differs from the requested one), so no
 * state is set synchronously inside the effect.
 */
function useAsync<T>(requestKey: string, load: (() => Promise<T>) | null, errorText: string): AsyncState<T> {
  const [nonce, setNonce] = useState(0);
  const fullKey = `${requestKey}#${nonce}`;
  const [state, setState] = useState<{ key: string | null; data: T | null; error: string | null }>({ key: null, data: null, error: null });

  useEffect(() => {
    if (!load) return;
    let alive = true;
    load()
      .then((data) => alive && setState({ key: fullKey, data, error: null }))
      .catch((e: Error) => alive && setState((s) => ({ key: fullKey, data: s.data, error: e?.message || errorText })));
    return () => {
      alive = false;
    };
    // `load` is recreated each render; the request key captures its inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullKey]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data: state.data, loading: !!load && state.key !== fullKey, error: state.error, reload };
}

export function useReceiptList(filter: ListFilter): AsyncState<ReceiptSummary[]> {
  const { db, dataVersion, session } = useApp();
  const scopedFilter = session ? { ...filter, ownerUserId: session.user.id } : filter;
  const key = JSON.stringify(scopedFilter);
  return useAsync(`list|${key}|${dataVersion}`, () => listReceipts(db, scopedFilter), 'Could not load receipts.');
}

export function useReceipt(id: string | undefined): AsyncState<Receipt> {
  const { db, dataVersion, session } = useApp();
  // getReceipt resolves null for a missing receipt; data is null until loaded either way.
  const res = useAsync<Receipt | null>(
    `one|${id}|${session?.user.id ?? ''}|${dataVersion}`,
    id
      ? async () => {
          const receipt = await getReceipt(db, id);
          return session && receipt?.ownerUserId !== session.user.id ? null : receipt;
        }
      : null,
    'Could not load the receipt.',
  ) as AsyncState<Receipt>;
  if (!res.loading && !res.error && id && res.data === null) return { ...res, error: 'This receipt no longer exists.' };
  return res;
}
