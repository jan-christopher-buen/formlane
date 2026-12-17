import sharp from 'sharp'

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_IMAGE_PIXELS = 40_000_000
export const MAX_IMAGE_DIMENSION = 10_000
export const IMAGE_WIDTHS = [400, 800, 1600] as const
export type ImageWidth = (typeof IMAGE_WIDTHS)[number]
export class InvalidImageError extends Error {}

// Bound both libvips and the number of simultaneous decoded images.
sharp.concurrency(1)
let active = 0
const waiting: Array<() => void> = []
async function acquire() {
  if (active >= 2) await new Promise<void>((resolve) => waiting.push(resolve))
  else active++
}
function release() {
  const next = waiting.shift()
  if (next) next()
  else active--
}

export async function processImage(
  input: Buffer,
): Promise<Map<ImageWidth, Buffer>> {
  if (!input.length || input.length > MAX_IMAGE_BYTES)
    throw new InvalidImageError('Invalid image size')
  await acquire()
  try {
    const image = sharp(input, {
      failOn: 'warning',
      limitInputPixels: MAX_IMAGE_PIXELS,
      animated: true,
    })
    const metadata = await image.metadata()
    if (
      !['jpeg', 'png', 'webp'].includes(metadata.format ?? '') ||
      !metadata.width ||
      !metadata.height ||
      (metadata.pages ?? 1) !== 1 ||
      metadata.width > MAX_IMAGE_DIMENSION ||
      metadata.height > MAX_IMAGE_DIMENSION ||
      metadata.width * metadata.height > MAX_IMAGE_PIXELS
    )
      throw new InvalidImageError('Unsupported image')
    const output = new Map<ImageWidth, Buffer>()
    for (const width of IMAGE_WIDTHS) {
      output.set(
        width,
        await sharp(input, {
          failOn: 'warning',
          limitInputPixels: MAX_IMAGE_PIXELS,
        })
          .rotate()
          .resize({
            width,
            height: width,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: 82 })
          .toBuffer(),
      )
    }
    return output
  } catch (error) {
    if (error instanceof InvalidImageError) throw error
    throw new InvalidImageError('Invalid or unsupported image')
  } finally {
    release()
  }
}
