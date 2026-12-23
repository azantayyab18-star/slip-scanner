export interface OcrPoint {
  x: number;
  y: number;
}

export interface OcrLine {
  text: string;
  frame?: { left: number; top: number; width: number; height: number };
  /** ML Kit corner points: top-left, top-right, bottom-right, bottom-left. */
  cornerPoints?: readonly OcrPoint[];
}

interface Placed {
  text: string;
  cx: number;
  cy: number;
  left: number;
  right: number;
  height: number;
  slope: number | null;
}

function place(l: OcrLine): Placed | null {
  const text = l.text.trim();
  if (!text) return null;
  const cp = l.cornerPoints;
  if (cp && cp.length === 4) {
    const [tl, tr, br, bl] = cp;
    const dx = tr.x - tl.x;
    const xs = cp.map((p) => p.x);
    return {
      text,
      cx: (tl.x + tr.x + br.x + bl.x) / 4,
      cy: (tl.y + tr.y + br.y + bl.y) / 4,
      left: Math.min(...xs),
      right: Math.max(...xs),
      height: Math.max(1, Math.hypot(bl.x - tl.x, bl.y - tl.y)),
      slope: dx > 0 ? (tr.y - tl.y) / dx : null,
    };
  }
  if (l.frame) {
    const f = l.frame;
    return { text, cx: f.left + f.width / 2, cy: f.top + f.height / 2, left: f.left, right: f.left + f.width, height: Math.max(1, f.height), slope: null };
  }
  return null;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * ML Kit returns text blocks that often split a receipt row into columns
 * ("MILK" ... "1.29"). Rebuild visual rows: correct for photo tilt using the
 * median text slope, group lines whose straightened centres are close, never
 * merge two lines from the same column, then order each row left-to-right.
 */
export function linesToRows(lines: OcrLine[]): string[] {
  const placed: Placed[] = [];
  const unplaced: string[] = [];
  for (const l of lines) {
    const p = place(l);
    if (p) placed.push(p);
    else if (l.text.trim()) unplaced.push(l.text.trim());
  }
  if (!placed.length) return unplaced;

  const pair = separateVoucher(placed);
  if (pair) {
    const receipt = buildRows(pair.receipt);
    // Preserve face value as evidence for a split payment without letting the
    // second slip's total compete with the purchase total or its VAT lines.
    const voucher = buildRows(pair.voucher).map(text => text.replace(/^\s*TOTAL\b\s*:?/i, 'Voucher face value '));
    return [...receipt, ...voucher, ...unplaced];
  }
  return [...buildRows(placed), ...unplaced];
}

// Split only across clear vertical whitespace with independent document
// headings. Ordinary item and price columns must stay on the same receipt.
function separateVoucher(lines: Placed[]) {
  if (!lines.some(l => /\bRe[- ]?turn\b/i.test(l.text))) return null;
  const sorted = [...lines].sort((a, b) => a.left - b.left);
  const minimumGap = median(lines.map(l => l.height));
  let edge = sorted[0].right;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].left - edge >= minimumGap && i >= 3 && sorted.length - i >= 3) {
      const left = sorted.slice(0, i);
      const right = sorted.slice(i);
      for (const [receipt, voucher] of [[left, right], [right, left]]) {
        if (voucher.some(l => /\bRe[- ]?turn\b/i.test(l.text)) &&
            voucher.some(l => /\b(?:PET|voucher|cans?)\b/i.test(l.text)) &&
            voucher.some(l => /^total\b/i.test(l.text)) &&
            receipt.some(l => /\b(?:VAT|paid by|EFT)\b/i.test(l.text)) &&
            receipt.some(l => /\btotal\b/i.test(l.text))) return { receipt, voucher };
      }
    }
    edge = Math.max(edge, sorted[i].right);
  }
  return null;
}

function buildRows(placed: Placed[]): string[] {
  // Only reasonably long lines give a reliable angle. Receipts curl, so the angle
  // is taken from the lines nearby instead of one value for the whole photo.
  const angled = placed.filter((p) => p.slope !== null && p.right - p.left > p.height * 2);
  const slopeAt = (y: number) =>
    median([...angled].sort((a, b) => Math.abs(a.cy - y) - Math.abs(b.cy - y)).slice(0, 5).map((p) => p.slope!));
  const overall = median(angled.map((p) => p.slope!));
  const originX = median(placed.map((p) => p.cx));

  // Left to right, so each fragment is compared with its closest neighbour in a row.
  const rows: { y: number; height: number; parts: Placed[] }[] = [];
  for (const it of [...placed].sort((a, b) => a.left - b.left || a.cy - b.cy)) {
    let best: (typeof rows)[number] | null = null;
    let bestDist = Infinity;
    for (const row of rows) {
      const last = row.parts[row.parts.length - 1];
      const dist = Math.abs(it.cy - (last.cy + slopeAt((it.cy + last.cy) / 2) * (it.cx - last.cx)));
      if (dist > Math.min(row.height, it.height) * 0.6 || dist >= bestDist) continue;
      // Two lines that overlap horizontally belong to different rows of the same column.
      if (row.parts.some((p) => it.left < p.right - 2 && it.right > p.left + 2)) continue;
      best = row;
      bestDist = dist;
    }
    if (best) {
      best.parts.push(it);
      best.height = Math.max(best.height, it.height);
    } else {
      rows.push({ y: it.cy - overall * (it.cx - originX), height: it.height, parts: [it] });
    }
  }
  const built = rows
    .sort((a, b) => a.y - b.y)
    .map((r) =>
      r.parts
        .sort((a, b) => a.left - b.left)
        .map((p) => p.text)
        .join('   '),
    );
  return built;
}
