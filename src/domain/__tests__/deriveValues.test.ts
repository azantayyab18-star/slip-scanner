import { mergeAiResult } from '../aiMerge';
import { deriveDraftValues, inferRateBp } from '../derive';
import { parseReceiptText } from '../parser/parseReceipt';
import { validateReceipt } from '../validate';
import type { ReceiptDraft, VatLine } from '../types';

const opts = { defaultCurrency: 'EUR', region: 'IE' as const, today: '2026-12-14' };
const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

const draft = (overrides: Partial<ReceiptDraft> = {}): ReceiptDraft => ({
  merchant: 'Shop',
  date: '2026-12-14',
  currency: 'EUR',
  currencyDetected: true,
  sources: {
    merchant: 'printed',
    date: 'printed',
    currency: 'printed',
    subtotal: 'unidentified',
    discount: 'unidentified',
    vat: 'unidentified',
    total: 'unidentified',
  },
  subtotal: null,
  discount: null,
  vat: null,
  total: null,
  vatStatus: 'not_identified',
  vatTreatment: 'unknown',
  vatLines: [],
  confidence: { merchant: 'high', date: 'high', total: 'high', vat: 'none' },
  notes: [],
  rawText: '',
  source: 'ocr',
  ...overrides,
});

const line = (overrides: Partial<VatLine> = {}): VatLine => ({
  code: null,
  rateBp: null,
  net: null,
  vat: null,
  gross: null,
  source: 'printed',
  ...overrides,
});

describe('Aramark Garda Headquarters fixture', () => {
  const text = [
    'ARAMARK',
    'GARDA HEADQUARTERS',
    '11/12/2026 12:15',
    'TOTAL 6.50',
    'VAT ANALYSIS',
    'NET VAT',
    '2.60 0.60',
    '3.03 0.27',
  ];

  test('infers both VAT rates and derives gross, subtotal and aggregate VAT', () => {
    const d = parseReceiptText(text, opts);

    expect(d.merchant).toBe('Aramark');
    expect(d.total).toBe(650);
    expect(d.vat).toBe(87);
    expect(d.subtotal).toBe(563);
    expect(d.vatStatus).toBe('calculated');
    expect(d.sources.total).toBe('printed');
    expect(d.sources.subtotal).toBe('calculated');
    expect(d.vatLines.map((l) => l.rateBp)).toEqual([2300, 900]);
    expect(d.vatLines.map((l) => [l.net, l.vat, l.gross])).toEqual([
      [260, 60, 320],
      [303, 27, 330],
    ]);
    expect(d.vatLines.every((l) => l.source === 'calculated')).toBe(true);
    expect(d.vatLines.every((l) => l.rateSource === 'calculated')).toBe(true);
    expect(d.notes.join(' ')).toMatch(/rate was inferred/i);
    expect(codes(validateReceipt(d, { region: 'IE', today: opts.today }))).not.toContain('vat_lines_mismatch');
  });

  test('the 9% line is inferred dynamically, not hardcoded', () => {
    const d = parseReceiptText(text, opts);
    const second = d.vatLines[1];
    expect(inferRateBp(second.net, second.vat, [2300])).toBeNull();
    expect(inferRateBp(second.net, second.vat, [2300, 900])).toBe(900);
  });
});

describe('VAT amount derivation', () => {
  test('missing VAT is derived from printed net and gross', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'TOTAL 12.00', 'VAT ANALYSIS', 'RATE NET GROSS', '23.00% 9.76 12.00'],
      opts,
    );

    expect(d.vatLines).toHaveLength(1);
    expect(d.vatLines[0]).toMatchObject({ rateBp: 2300, net: 976, vat: 224, gross: 1200 });
    expect(d.vat).toBe(224);
    expect(d.vatStatus).toBe('calculated');
    expect(d.sources.vat).toBe('calculated');
  });

  test('missing net is derived from printed VAT and gross', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'TOTAL 12.00', 'VAT ANALYSIS', 'RATE VAT GROSS', '23.00% 2.24 12.00'],
      opts,
    );

    expect(d.vatLines[0]).toMatchObject({ net: 976, vat: 224, gross: 1200 });
  });

  test('missing gross is derived from printed net and VAT', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'TOTAL 12.00', 'VAT ANALYSIS', 'RATE NET VAT', '23.00% 9.76 2.24'],
      opts,
    );

    expect(d.vatLines[0]).toMatchObject({ net: 976, vat: 224, gross: 1200 });
  });

  test('missing total and subtotal are calculated from a complete VAT breakdown', () => {
    const d = parseReceiptText(['SHOP', '14/12/2026', 'VAT ANALYSIS', 'NET VAT', '10.00 2.30'], opts);

    expect(d.total).toBe(1230);
    expect(d.subtotal).toBe(1000);
    expect(d.vat).toBe(230);
    expect(d.sources.total).toBe('calculated');
    expect(d.sources.subtotal).toBe('calculated');
  });

  test('an incorrect printed total is flagged, never overwritten', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'TOTAL 9.00', 'VAT ANALYSIS', 'RATE NET VAT', '23.00% 9.76 2.24'],
      opts,
    );

    expect(d.total).toBe(900);
    expect(d.sources.total).toBe('printed');
    expect(codes(validateReceipt(d, { region: 'IE', today: opts.today }))).toContain('vat_gross_mismatch');
  });

  test('an unreadable rate stays unidentified when no supported rate matches', () => {
    const d = parseReceiptText(['SHOP', '14/12/2026', 'TOTAL 7.11', 'VAT ANALYSIS', 'NET VAT', '7.00 0.11'], opts);

    expect(d.vatLines[0].rateBp).toBeNull();
    expect(codes(validateReceipt(d, { region: 'IE', today: opts.today }))).toContain('vat_rate_unidentified');
  });

  test('an unreadable amount leaves the line incomplete and asks for review', () => {
    // A rate alone is not enough to invent an amount.
    const d = draft({
      total: 1200,
      sources: { ...draft().sources, total: 'printed' },
      vatLines: [line({ rateBp: 2300 })],
    });
    const derived = deriveDraftValues(d, { region: 'IE' });

    expect(derived.vatLines[0].vat).toBeNull();
    expect(derived.vat).toBeNull();
    expect(codes(validateReceipt(derived, { region: 'IE', today: opts.today }))).toContain('vat_line_incomplete');
  });

  test('rounding stays in integer cents', () => {
    // 2.60 at 23% is 0.598 -> 0.60; 3.03 at 8.91% rounds to the 9% line.
    expect(inferRateBp(260, 60, [2300])).toBe(2300);
    expect(inferRateBp(303, 27, [900])).toBe(900);
    expect(inferRateBp(3, 0, [0, 900])).toBe(0);
  });
});

describe('date and field conflicts', () => {
  test('a labelled purchase date wins over a printed/terminal date', () => {
    const d = parseReceiptText(
      ['SHOP', 'PRINTED 01/12/2026', 'TERMINAL 02/12/2026', 'DATE 03/12/2026', 'TOTAL 5.00'],
      opts,
    );

    expect(d.date).toBe('2026-12-03');
    expect(d.dateCandidates).toEqual(expect.arrayContaining(['2026-12-01', '2026-12-02', '2026-12-03']));
    expect(d.notes.join(' ')).toMatch(/Several dates were printed/i);
    expect(codes(validateReceipt(d, { region: 'IE', today: opts.today }))).toContain('date_conflict');
  });

  test('conflicting merchant and currency evidence is reported', () => {
    const d = parseReceiptText(['CENTRA', 'ALDI', '€10.00', '£2.00', 'TOTAL 10.00'], opts);

    expect(d.merchant).toBe('Centra');
    expect(d.sources.merchant).toBe('conflict');
    expect(d.notes.join(' ')).toMatch(/Two possible merchants/i);
    expect(d.notes.join(' ')).toMatch(/More than one currency/i);
  });
});

describe('review edits and dependent recalculation', () => {
  test('derivation is idempotent and keeps calculated labels', () => {
    const once = parseReceiptText(
      ['SHOP', '14/12/2026', 'VAT ANALYSIS', 'NET VAT', '10.00 2.30'],
      opts,
    );
    const twice = deriveDraftValues(once, { region: 'IE' });

    expect(twice.total).toBe(once.total);
    expect(twice.subtotal).toBe(once.subtotal);
    expect(twice.sources).toEqual(once.sources);
    expect(twice.sources.total).toBe('calculated');
    expect(twice.sources.subtotal).toBe('calculated');
    expect(twice.notes.filter((n) => /Total was calculated/.test(n))).toHaveLength(1);
  });

  test('a value the user verified is labelled verified and never overwritten', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'VAT ANALYSIS', 'NET VAT', '10.00 2.30'],
      opts,
    );
    const edited = deriveDraftValues(
      {
        ...d,
        total: 1230,
        subtotal: 1000,
        vat: 230,
        sources: { ...d.sources, total: 'verified', subtotal: 'verified', vat: 'verified' },
      },
      { region: 'IE' },
    );

    expect(edited.total).toBe(1230);
    expect(edited.subtotal).toBe(1000);
    expect(edited.vat).toBe(230);
    expect(edited.sources.total).toBe('verified');
    expect(edited.sources.subtotal).toBe('verified');
    expect(edited.sources.vat).toBe('verified');
  });

  test('editing a VAT line recalculates missing dependent amounts', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'TOTAL 12.00', 'VAT ANALYSIS', 'RATE NET GROSS', '23.00% 9.76 12.00'],
      opts,
    );
    // The user clears the line VAT; net and gross stay printed, so VAT is their difference.
    const editedLine = { ...d.vatLines[0], vat: null, source: 'verified' as const };
    const next = deriveDraftValues(
      { ...d, vatLines: [editedLine], vat: null, vatStatus: 'not_identified' },
      { region: 'IE' },
    );

    expect(next.vatLines[0]).toMatchObject({ net: 976, vat: 224, gross: 1200 });
    expect(next.vat).toBe(224);
    expect(next.vatStatus).toBe('calculated');
    expect(next.sources.vat).toBe('calculated');
  });
});

describe('AI reconciliation', () => {
  test('unsupported AI amounts are rejected', () => {
    const base = draft({ rawText: 'SHOP\nTOTAL 12.00', total: null });
    const { draft: merged, rejected } = mergeAiResult(base, { total: '99.99' });

    expect(merged.total).toBeNull();
    expect(rejected).toContain('total');
    expect(merged.source).not.toBe('ocr_ai');
  });

  test('AI VAT lines are verified, de-duplicated and completed', () => {
    const base = draft({ rawText: 'SHOP\nTOTAL 12.00\nNET 9.76 VAT 2.24' });
    const { draft: merged, accepted } = mergeAiResult(
      base,
      {
        vatLines: [
          { rate: '23', net: '9.76', vat: '2.24' },
          { rate: '23', net: '9.76', vat: '2.24' },
        ],
      },
      { region: 'IE' },
    );

    expect(accepted).toContain('vatLines');
    expect(merged.vatLines).toHaveLength(1);
    expect(merged.vatLines[0]).toMatchObject({ rateBp: 2300, net: 976, vat: 224, gross: 1200 });
    expect(merged.vat).toBe(224);
    expect(merged.source).toBe('ocr_ai');
  });

  test('an AI-suggested rate that is not printed is not trusted', () => {
    const base = draft({ rawText: 'SHOP\nTOTAL 12.00\n9.76 VAT 2.24' });
    const { draft: merged } = mergeAiResult(
      base,
      { vatLines: [{ rate: '5', net: '9.76', vat: '2.24' }] },
      { region: 'IE' },
    );

    // 9.76 / 2.24 matches the supported 23% rate, not the unprinted 5%.
    expect(merged.vatLines[0]).toMatchObject({ rateBp: 2300, rateSource: 'calculated' });
  });

  test('duplicate VAT lines are removed and flagged by validation', () => {
    const duplicated = draft({
      vat: 448,
      vatStatus: 'printed',
      total: 2400,
      vatLines: [
        line({ rateBp: 2300, net: 976, vat: 224, gross: 1200 }),
        line({ rateBp: 2300, net: 976, vat: 224, gross: 1200 }),
      ],
    });

    const merged = mergeAiResult(duplicated, {}).draft;
    expect(merged.vatLines).toHaveLength(1);
    expect(codes(validateReceipt({ ...duplicated, total: 2400 }, { region: 'IE', today: opts.today }))).toContain('vat_duplicate');
  });
});

describe('legacy and incomplete receipts', () => {
  test('valid VAT lines do not become unidentified when the aggregate is missing', () => {
    const d = draft({
      total: 1200,
      vat: null,
      vatStatus: 'not_identified',
      vatLines: [line({ rateBp: 2300, net: 976, vat: 224, gross: 1200 })],
    });
    const issues = validateReceipt(d, { region: 'IE', today: opts.today });

    expect(codes(issues)).not.toContain('vat_unknown');
    expect(codes(issues)).toContain('vat_summary_missing');
  });

  test('printed values are never overwritten by derivation', () => {
    const d = draft({
      total: 900,
      subtotal: 1000,
      vat: 230,
      vatStatus: 'printed',
      vatLines: [line({ rateBp: 2300, net: 976, vat: 224, gross: 1200 })],
      sources: { ...draft().sources, total: 'printed', subtotal: 'printed', vat: 'printed' },
    });
    const merged = mergeAiResult(d, { total: '9.00' }).draft;

    expect(merged.total).toBe(900);
    expect(merged.subtotal).toBe(1000);
    expect(merged.vat).toBe(230);
  });
});
