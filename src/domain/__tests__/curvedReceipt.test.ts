import { linesToRows, type OcrLine } from '../parser/layout';

const line = (text: string, x: number, y: number, w: number, slope: number): OcrLine => {
  const dy = slope * w;
  return { text, cornerPoints: [{ x, y }, { x: x + w, y: y + dy }, { x: x + w, y: y + dy + 20 }, { x, y: y + 20 }] };
};

test('pairs labels with amounts when the tilt changes down a curled receipt', () => {
  const lines = [0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07].flatMap((s, i) => {
    const y = 100 + i * 60;
    // Both columns sit on the same sloped baseline, 500px apart.
    return [line(`ITEM${i}`, 0, y, 150, s), line(`${i}.00`, 500, y + s * 500, 60, s)];
  });
  expect(linesToRows(lines)).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => `ITEM${i}   ${i}.00`));
});
