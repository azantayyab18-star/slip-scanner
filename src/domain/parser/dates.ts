const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12,
};

export function toIsoDate(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function isValidIsoDate(s: string | null | undefined): s is string {
  if (!s) return false;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return !!m && toIsoDate(+m[1], +m[2], +m[3]) === s;
}

export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Find dates in one row. Day-first ordering (IE/GB), swapping only when unambiguous. */
export function findDatesInRow(row: string): string[] {
  const out: string[] = [];
  const up = row.toUpperCase();
  for (const m of up.matchAll(/(?<!\d)(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?!\d)/g)) {
    const iso = toIsoDate(+m[1], +m[2], +m[3]);
    if (iso) out.push(iso);
  }
  for (const m of up.matchAll(/(?<![\d.,])(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2}|\d{4})(?![\d.,]\d)/g)) {
    let d = +m[1];
    let mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    const iso = toIsoDate(+m[3], mo, d);
    if (iso) out.push(iso);
  }
  for (const m of up.matchAll(
    /(?<!\d)(\d{1,2})(?:ST|ND|RD|TH)?[\s\-\/.]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEPT?|OCT|NOV|DEC)[A-Z]*[\s\-\/.,]*(\d{4}|\d{2})(?!\d)/g,
  )) {
    const iso = toIsoDate(+m[3], MONTHS[m[2]], +m[1]);
    if (iso) out.push(iso);
  }
  for (const m of up.matchAll(
    /\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEPT?|OCT|NOV|DEC)[A-Z]*\.?\s+(\d{1,2})(?:ST|ND|RD|TH)?,?\s+(\d{4})(?!\d)/g,
  )) {
    const iso = toIsoDate(+m[3], MONTHS[m[1]], +m[2]);
    if (iso) out.push(iso);
  }
  return out;
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
