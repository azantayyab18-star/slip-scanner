import type { AiReceipt } from '@/domain/aiMerge';

export interface AiConfig {
  baseUrl: string;
  token?: string;
}

export class AiError extends Error {}

/**
 * Calls the user's own Receiptly AI backend (server/index.mjs), which holds the
 * Gemini API key. Only the OCR text is sent, never the image.
 */
export async function requestAiParse(cfg: AiConfig, text: string, ctx: { currency: string; region: string }): Promise<AiReceipt> {
  const base = cfg.baseUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw new AiError('Set a valid AI backend URL in Settings.');
  const controller = new AbortController();
  // Generous enough to cover a free-tier backend waking from sleep.
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(`${base}/v1/parse-receipt`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.token ? { 'x-receiptly-token': cfg.token } : {}),
      },
      body: JSON.stringify({ text: text.slice(0, 12000), currency: ctx.currency, region: ctx.region }),
      signal: controller.signal,
    });
    if (!res.ok) throw new AiError(`AI service responded with ${res.status}.`);
    const json = (await res.json()) as { receipt?: AiReceipt };
    if (!json || typeof json !== 'object' || !json.receipt) throw new AiError('AI service returned an unexpected response.');
    return json.receipt;
  } catch (e) {
    if (e instanceof AiError) throw e;
    if ((e as Error)?.name === 'AbortError') throw new AiError('AI service timed out.');
    throw new AiError('Could not reach the AI service. Check your connection and backend URL.');
  } finally {
    clearTimeout(timer);
  }
}

export async function pingAi(cfg: AiConfig): Promise<boolean> {
  try {
    const res = await fetch(`${cfg.baseUrl.trim().replace(/\/+$/, '')}/health`, {
      headers: cfg.token ? { 'x-receiptly-token': cfg.token } : undefined,
    });
    return res.ok;
  } catch {
    return false;
  }
}
