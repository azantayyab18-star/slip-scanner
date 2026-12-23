// A fixed-size luminance thumbnail keeps full-resolution photos out of JS.
// Coordinates travel back to native as TL, TR, BR, BL in the unit square.
const N = 256;
type Outline = { corners: number[]; left: number; right: number; top: number; bottom: number; area: number };

function components(gray: Uint8Array, threshold: number): Outline[] {
  const seen = new Uint8Array(gray.length);
  const queue = new Int32Array(gray.length);
  const candidates: Outline[] = [];
  let end = 0;
  function visit(i: number) {
    if (!seen[i] && gray[i] >= threshold) {
      seen[i] = 1;
      queue[end++] = i;
    }
  }
  for (let i = 0; i < gray.length; i++) {
    if (seen[i] || gray[i] < threshold) continue;
    end = 0;
    visit(i);
    let left = N, top = N, right = 0, bottom = 0;
    let minSum = 2 * N, maxSum = 0, minDiff = N, maxDiff = -N;
    const corners = new Array<number>(8);
    for (let j = 0; j < end; j++) {
      const k = queue[j];
      const x = k % N, y = Math.floor(k / N);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      if (x + y < minSum) { minSum = x + y; corners[0] = x; corners[1] = y; }
      if (x - y > maxDiff) { maxDiff = x - y; corners[2] = x; corners[3] = y; }
      if (x + y > maxSum) { maxSum = x + y; corners[4] = x; corners[5] = y; }
      if (x - y < minDiff) { minDiff = x - y; corners[6] = x; corners[7] = y; }
      if (x > 0) visit(k - 1);
      if (x < N - 1) visit(k + 1);
      if (y > 0) visit(k - N);
      if (y < N - 1) visit(k + N);
    }
    const width = right - left + 1, height = bottom - top + 1;
    if (end < 0.035 * gray.length || width < 22 || height < 65 || end < width * height * 0.52) continue;
    if (width >= N - 2 && height >= N - 2) continue;
    const [ax, ay, bx, by, cx, cy, dx, dy] = corners;
    if (bx - ax < width * 0.5 || cx - dx < width * 0.5 ||
        dy - ay < height * 0.6 || cy - by < height * 0.6) continue;
    // Keep a little paper beyond the detected edges to protect edge text.
    const padded = corners.map((v, n) => {
      const sign = [0, 1, 3, 6].includes(n) ? -1 : 1;
      return Math.max(0, Math.min(1, (v + 0.5 + sign * 2) / N));
    });
    candidates.push({ corners: padded, left, right, top, bottom, area: end });
  }
  return candidates.sort((a, b) => b.area - a.area);
}

export function slipOutlines(gray: Uint8Array): number[] {
  if (gray.length !== N * N) return [];
  // Estimate paper and surface brightness from the frame itself. Median
  // border samples are less sensitive to shadows than a single corner.
  const border: number[] = [];
  const samples: number[] = [];
  for (let i = 0; i < N; i++) {
    border.push(gray[i], gray[gray.length - 1 - i], gray[i * N], gray[(i + 1) * N - 1]);
  }
  for (let i = 0; i < gray.length; i += 17) samples.push(gray[i]);
  const background = border.sort((a, b) => a - b)[border.length / 2];
  const paper = samples.sort((a, b) => a - b)[Math.floor(samples.length * 0.9)];
  if (paper - background < 32) return [];

  let single: Outline | undefined;
  for (const fraction of [0.5, 0.34, 0.66]) {
    const found = components(gray, background + (paper - background) * fraction);
    const main = found[0];
    if (!main || main.area < gray.length * 0.09) continue;
    const partner = found.slice(1).find(b => {
      const overlap = Math.min(main.bottom, b.bottom) - Math.max(main.top, b.top);
      // Parallel tilted edges can overlap in their axis-aligned bounds.
      const horizontal = Math.min(main.right, b.right) - Math.max(main.left, b.left);
      return horizontal < 0.2 * Math.min(main.right - main.left, b.right - b.left) &&
        overlap > 0.55 * Math.min(main.bottom - main.top, b.bottom - b.top) &&
        b.area >= main.area * 0.14;
    });
    if (partner) return [main, partner].sort((a, b) => a.left - b.left).flatMap(c => c.corners);
    if (!single || main.area > single.area) single = main;
  }
  if (!single) return [];
  // A second pale strip can be too faint or fragmented for a reliable quad.
  // In that case retain the full frame instead of losing a possible voucher.
  let outside = 0;
  for (let k = 0; k < gray.length; k++) {
    if ((k % N < single.left - 3 || k % N > single.right + 3) &&
        gray[k] > background + (paper - background) * 0.32) outside++;
  }
  return outside > gray.length * 0.025 ? [] : single.corners;
}
