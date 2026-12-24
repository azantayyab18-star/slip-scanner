import { fitReceipt, FULL_RECEIPT, moveCropCorner, toPixelCrop } from './receiptCrop';

test('a wide photo with a second slip on the right maps the crop to the first slip only', () => {
  const image = { width: 2400, height: 1600 };
  const preview = fitReceipt(image, { width: 360, height: 520 });
  expect(preview).toEqual({ width: 360, height: 240 });
  const firstSlip = moveCropCorner(
    moveCropCorner(FULL_RECEIPT, 'topLeft', 30, 15, preview),
    'bottomRight', -150, -15, preview,
  );
  expect(toPixelCrop(firstSlip, image)).toEqual({ originX: 200, originY: 100, width: 1200, height: 1400 });
});

test('a long upright receipt fits without losing its ends and keeps full-resolution pixel bounds', () => {
  const image = { width: 900, height: 3600 };
  expect(fitReceipt(image, { width: 300, height: 480 })).toEqual({ width: 120, height: 480 });
  expect(toPixelCrop(FULL_RECEIPT, image)).toEqual({ originX: 0, originY: 0, ...image });
});

test('corners cannot cross, collapse the crop, or leave the photo', () => {
  const preview = { width: 200, height: 200 };
  expect(moveCropCorner(FULL_RECEIPT, 'topLeft', -300, -300, preview)).toEqual(FULL_RECEIPT);
  const small = moveCropCorner(FULL_RECEIPT, 'bottomRight', -300, -300, preview);
  expect(toPixelCrop(small, { width: 1000, height: 1000 })).toEqual({ originX: 0, originY: 0, width: 230, height: 230 });
  expect(toPixelCrop({ left: 0.99, top: 0.99, right: 1, bottom: 1 }, { width: 10, height: 10 }))
    .toEqual({ originX: 9, originY: 9, width: 1, height: 1 });
});
