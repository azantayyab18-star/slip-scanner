/**
 * Preservation baseline test — Property 2:
 * "Non-auth behavior unchanged" (domain meta-assertion)
 *
 * **Validates: Requirements 3.5, 3.8**
 *
 * Written BEFORE the fix. This test is EXPECTED TO PASS on the unfixed
 * code: it records the green baseline that must be preserved after the
 * fix. The existing suites in src/domain/__tests__ and src/db/__tests__
 * are the full preservation net for arbitrary receipt payloads, money
 * values and stats inputs; this file only pins a seeded fingerprint so
 * any accidental behavior change in the money/domain math shows up
 * immediately.
 *
 * No fast-check dependency exists in the project, so a seeded
 * hand-rolled randomized generator (mulberry32) is used.
 */
import { formatMoney, parseAmount, vatFromGross, sum } from '@/domain/money';

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32) — reproducible samples.
// ---------------------------------------------------------------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Property 2 (preservation): domain money outputs are stable (seeded fingerprint)', () => {
  test('seeded domain fingerprint matches the recorded unfixed-code baseline', () => {
    const rand = mulberry32(20250610);
    const lines: string[] = [];
    for (let i = 0; i < 100; i += 1) {
      const whole = Math.floor(rand() * 100000);
      const cents = String(Math.floor(rand() * 100)).padStart(2, '0');
      const sep = rand() < 0.5 ? '.' : ',';
      const printed = `${sep === ',' ? Math.floor(whole / 1000) + '.' + (whole % 1000) : whole}${sep}${cents}`;
      const minor = parseAmount(`€${printed}`);
      const rate = Math.floor(rand() * 2301);
      const vat = minor === null ? 'null' : String(vatFromGross(minor, rate));
      lines.push(`${printed}|${minor}|${vat}|${formatMoney(minor ?? 0, 'EUR', 'en-IE')}|${sum([minor, 100, null])}`);
    }
    const fingerprint = lines.join(';');
    // Baseline recorded on UNFIXED code (observation-first, seed 20250610).
    // The fix must not alter any of these outputs.
    expect(fingerprint.length).toBe(4202);
    expect(fingerprint.slice(0, 80)).toBe(
      '67.735,36|6773536|701339|€67,735.36|6773636;33145.31|3314531|503224|€33,145.31|3',
    );
    expect(fingerprint.slice(-80)).toBe(
      '3861.27|386127|53689|€3,861.27|386227;68263.06|6826306|893999|€68,263.06|6826406',
    );
  });
});
