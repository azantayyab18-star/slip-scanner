import { slipOutlines } from '../slipOutlines';

function paper(frame: Uint8Array, x: number, y: number, w: number, h: number, tilt = 0, value = 225) {
  for (let row = 0; row < h; row++) {
    const start = (y + row) * 256 + x + Math.round(row * tilt / h);
    frame.fill(value, start, start + w);
    if (row % 9 === 6) frame.fill(28, start + 5, start + w - 5);
  }
}

test('keeps two tilted sheets in order even with text and a narrow gap', () => {
  const frame = new Uint8Array(65536).fill(40);
  paper(frame, 15, 10, 120, 235, 6);
  paper(frame, 140, 40, 94, 190, 7);
  const corners = slipOutlines(frame);
  expect(corners).toHaveLength(16);
  expect(corners[0]).toBeCloseTo(15 / 256, 1);
  expect(corners[8]).toBeCloseTo(140 / 256, 1);
  expect(corners[12]).toBeCloseTo(240 / 256, 1);
});

test('isolates a single receipt and ignores small highlights', () => {
  const frame = new Uint8Array(65536).fill(25);
  paper(frame, 60, 14, 115, 222, -12);
  paper(frame, 205, 60, 20, 12);
  expect(slipOutlines(frame)).toHaveLength(8);
});

test('keeps original on low contrast and partial second outlines', () => {
  const frame = new Uint8Array(65536).fill(210);
  paper(frame, 40, 20, 136, 203);
  expect(slipOutlines(frame)).toEqual([]);
  frame.fill(40);
  paper(frame, 40, 20, 136, 203);
  paper(frame, 194, 52, 20, 173);
  expect(slipOutlines(frame)).toEqual([]);
});
