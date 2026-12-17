import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import {
  InvalidImageError,
  MAX_IMAGE_BYTES,
  processImage,
} from '../src/images/process.js'
import { LocalImageStorage } from '../src/images/storage.js'

describe('product image processing and local storage', () => {
  it.each(['jpeg', 'png', 'webp'] as const)(
    'decodes %s and generates private responsive WebP images',
    async (format) => {
      const input = await sharp({
        create: { width: 600, height: 300, channels: 3, background: '#895230' },
      })
        .toFormat(format)
        .toBuffer()
      const variants = await processImage(input)
      expect([...variants.keys()]).toEqual([400, 800, 1600])
      const small = await sharp(variants.get(400)).metadata()
      const large = await sharp(variants.get(1600)).metadata()
      expect([small.format, small.width, small.height]).toEqual([
        'webp',
        400,
        200,
      ])
      expect([large.width, large.height]).toEqual([600, 300])
      expect(large.exif).toBeUndefined()
      const root = await mkdtemp(join(tmpdir(), 'formlane-images-'))
      try {
        const storage = new LocalImageStorage(root)
        const key = await storage.put(variants)
        expect(key).toMatch(/^[a-f0-9]{48}$/)
        expect(await storage.read(key, 400)).toEqual(variants.get(400))
        await expect(storage.read('../escape', 400)).rejects.toThrow()
        await storage.remove(key)
        await expect(storage.read(key, 400)).rejects.toThrow()
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
  )
  it('rejects invalid and oversized data', async () => {
    await expect(
      processImage(Buffer.from('not an image')),
    ).rejects.toBeInstanceOf(InvalidImageError)
    await expect(
      processImage(Buffer.alloc(MAX_IMAGE_BYTES + 1)),
    ).rejects.toBeInstanceOf(InvalidImageError)
  })
})
