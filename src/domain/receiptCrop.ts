export type Size = { width: number; height: number };
export type CropBounds = { left: number; top: number; right: number; bottom: number };
export type Corner = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';

export const FULL_RECEIPT: CropBounds = { left: 0, top: 0, right: 1, bottom: 1 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function fitReceipt(image: Size, viewport: Size): Size {
  const scale = Math.min(viewport.width / image.width, viewport.height / image.height);
  return { width: image.width * scale, height: image.height * scale };
}

/** Bounds are relative to the image itself, not the surrounding letterbox. */
export function moveCropCorner(bounds: CropBounds, corner: Corner, dx: number, dy: number, preview: Size): CropBounds {
  const minWidth = Math.min(0.5, 46 / preview.width);
  const minHeight = Math.min(0.5, 46 / preview.height);
  const next = { ...bounds };
  if (corner.endsWith('Left')) next.left = clamp(bounds.left + dx / preview.width, 0, bounds.right - minWidth);
  else next.right = clamp(bounds.right + dx / preview.width, bounds.left + minWidth, 1);
  if (corner.startsWith('top')) next.top = clamp(bounds.top + dy / preview.height, 0, bounds.bottom - minHeight);
  else next.bottom = clamp(bounds.bottom + dy / preview.height, bounds.top + minHeight, 1);
  return next;
}

export function toPixelCrop(bounds: CropBounds, image: Size) {
  const originX = clamp(Math.round(bounds.left * image.width), 0, image.width - 1);
  const originY = clamp(Math.round(bounds.top * image.height), 0, image.height - 1);
  const right = clamp(Math.round(bounds.right * image.width), originX + 1, image.width);
  const bottom = clamp(Math.round(bounds.bottom * image.height), originY + 1, image.height);
  return { originX, originY, width: right - originX, height: bottom - originY };
}
