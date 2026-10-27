import { merchantBreakdown, monthlyTrend, periodRange, summarize, type StatReceipt } from '../stats';

const r = (p: Partial<StatReceipt>): StatReceipt => ({
  merchant: 'Shop', date: '2026-10-01', createdAt: '2026-10-01T10:00:00.000Z', currency: 'EUR',
  total: 1000, vat: null, vatStatus: 'not_identified', ...p,
});

describe('stats', () => {
  test('unknown VAT is excluded, not counted as zero', () => {
    const s = summarize([
      r({ total: 1230, vat: 230, vatStatus: 'printed' }),
      r({ total: 500, vat: null, vatStatus: 'not_identified' }),
      r({ total: 400, vat: 0, vatStatus: 'printed' }),
      r({ total: 1000, vat: 187, vatStatus: 'estimated' }),
    ]);
    expect(s.spending).toBe(3130);
    expect(s.vatIdentified).toBe(417);
    expect(s.receiptsWithVat).toBe(3);
    expect(s.receiptsWithoutVat).toBe(1);
    expect(s.spendingWithoutVat).toBe(500);
    expect(s.estimatedVat).toBe(187);
  });

  test('period ranges', () => {
    expect(periodRange('this_month', '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('last_month', '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(periodRange('last_3_months', '2026-02-10')).toEqual({ from: '2025-12-01', to: '2026-02-28' });
    expect(periodRange('all')).toEqual({ from: null, to: null });
  });

  test('monthly trend buckets and merchant breakdown', () => {
    const data = [
      r({ date: '2026-10-03', total: 100, merchant: 'Tesco' }),
      r({ date: '2026-09-03', total: 200, merchant: 'tesco', vat: 20, vatStatus: 'printed' }),
      r({ date: null, createdAt: '2026-10-20T00:00:00Z', total: 50, merchant: 'Lidl' }),
    ];
    const t = monthlyTrend(data, 3, '2026-10-24');
    expect(t.map((b) => [b.key, b.spending, b.vat, b.count])).toEqual([
      ['2026-08', 0, 0, 0],
      ['2026-09', 200, 20, 1],
      ['2026-10', 150, 0, 2],
    ]);
    expect(merchantBreakdown(data)).toEqual([
      { merchant: 'Tesco', spending: 300, count: 2 },
      { merchant: 'Lidl', spending: 50, count: 1 },
    ]);
  });
});
