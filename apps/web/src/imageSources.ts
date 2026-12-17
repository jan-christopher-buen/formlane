/** Uploaded derivatives have fixed maximum dimensions, not fixed pixel widths. */
export function uploadedSources(path: string) {
  const match = /^\/api\/product-images\/([a-f0-9]{48})\/1600\.webp$/.exec(path)
  if (!match) return undefined
  const base = `/api/product-images/${match[1]}`
  return `${base}/800.webp 1x, ${base}/1600.webp 2x`
}
