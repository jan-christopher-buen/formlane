import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { ImageWidth } from './process.js'

export interface ImageStorage {
  put(images: Map<ImageWidth, Buffer>): Promise<string>
  read(key: string, width: ImageWidth): Promise<Buffer>
  remove(key: string): Promise<void>
}

const validKey = /^[a-f0-9]{48}$/
export class LocalImageStorage implements ImageStorage {
  private readonly root: string
  constructor(root: string) {
    this.root = resolve(root)
  }
  private path(key: string) {
    if (!validKey.test(key)) throw new Error('Invalid storage key')
    return join(this.root, key)
  }
  async put(images: Map<ImageWidth, Buffer>) {
    const key = randomBytes(24).toString('hex'),
      dir = this.path(key)
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    await mkdir(dir, { mode: 0o700 })
    try {
      for (const [width, data] of images)
        await writeFile(join(dir, `${width}.webp`), data, {
          flag: 'wx',
          mode: 0o600,
        })
      return key
    } catch (error) {
      await rm(dir, { recursive: true, force: true })
      throw error
    }
  }
  async read(key: string, width: ImageWidth) {
    if (![400, 800, 1600].includes(width)) throw new Error('Invalid image size')
    return readFile(join(this.path(key), `${width}.webp`))
  }
  async remove(key: string) {
    await rm(this.path(key), { recursive: true, force: true })
  }
}
