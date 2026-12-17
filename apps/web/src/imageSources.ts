const uploaded = /^\/api\/product-images\/([a-f0-9]{48})\/1600\.webp$/

/** Select by the rendered box's longest side; filenames are bounds, not intrinsic widths. */
export function imageDerivative(
  path: string,
  width: number,
  height: number,
  density: number,
) {
  const match = uploaded.exec(path)
  if (!match) return path
  if (width <= 0 || height <= 0) return undefined
  const required = Math.max(width, height) * Math.max(1, density || 1)
  const size = required <= 400 ? 400 : required <= 800 ? 800 : 1600
  return `/api/product-images/${match[1]}/${size}.webp`
}
export function isUploadedImage(path: string) {
  return uploaded.test(path)
}
