import type { Request } from 'express'
import busboy from 'busboy'
import { z } from 'zod'
import { colorId } from '../admin/products/ids.js'
import { imageId } from '../admin/products/validation.js'
import { ProductError } from '../admin/products/errors.js'
import { MAX_IMAGE_BYTES } from './process.js'

const metadata = z
  .array(
    z
      .object({
        alt: z.string().trim().min(1).max(200),
        replaceId: imageId.optional(),
        colorId: colorId.nullable().default(null),
      })
      .strict(),
  )
  .min(1)
  .max(2)
const version = z.coerce.number().int().min(1).max(2147483646)
export type Upload = {
  version: number
  metadata: z.infer<typeof metadata>
  files: Buffer[]
}
export async function parseUpload(req: Request): Promise<Upload> {
  const parser = (() => {
    try {
      return busboy({
        headers: req.headers,
        limits: {
          files: 2,
          fileSize: MAX_IMAGE_BYTES + 1,
          fields: 2,
          fieldSize: 4096,
          parts: 5,
        },
      })
    } catch {
      throw new ProductError(400, 'Invalid multipart request.')
    }
  })()
  return new Promise((resolve, reject) => {
    const files: Buffer[] = [],
      fields: Record<string, string> = {}
    let invalid = false,
      total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > 2 * MAX_IMAGE_BYTES + 16384) {
        invalid = true
        req.unpipe(parser)
        parser.destroy()
        req.resume()
        reject(new ProductError(413, 'Request too large.'))
      }
    })
    req.on('aborted', () => {
      parser.destroy()
      reject(new ProductError(400, 'Upload interrupted.'))
    })
    parser.on('file', (name, stream) => {
      if (name !== 'images') invalid = true
      const chunks: Buffer[] = []
      const index = files.length
      files.push(Buffer.alloc(0))
      let size = 0
      stream.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_IMAGE_BYTES) invalid = true
        else chunks.push(chunk)
      })
      stream.on('error', () => {
        invalid = true
      })
      stream.on('limit', () => {
        invalid = true
      })
      stream.on('end', () => {
        files[index] = Buffer.concat(chunks)
        if (!size || stream.truncated) invalid = true
      })
    })
    parser.on('field', (name, value, info) => {
      if (
        !['version', 'metadata'].includes(name) ||
        name in fields ||
        info.valueTruncated
      )
        invalid = true
      else fields[name] = value
    })
    for (const event of ['partsLimit', 'filesLimit', 'fieldsLimit'] as const)
      parser.on(event, () => {
        invalid = true
      })
    parser.on('error', () =>
      reject(new ProductError(400, 'Invalid multipart request.')),
    )
    parser.on('close', () => {
      let json: unknown
      try {
        json = JSON.parse(fields.metadata ?? '')
      } catch {
        invalid = true
      }
      const parsedMetadata = metadata.safeParse(json),
        parsedVersion = version.safeParse(fields.version)
      if (
        invalid ||
        !parsedMetadata.success ||
        !parsedVersion.success ||
        files.length !== parsedMetadata.data?.length
      ) {
        reject(new ProductError(400, 'Invalid image upload.'))
        return
      }
      resolve({
        files,
        metadata: parsedMetadata.data,
        version: parsedVersion.data,
      })
    })
    req.pipe(parser)
  })
}
