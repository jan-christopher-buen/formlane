import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import argon2 from 'argon2'
import { z } from 'zod'

export const emailSchema = z
  .string()
  .trim()
  .max(254)
  .email()
  .regex(/^[\x21-\x7e]+$/)
  .transform((value) => value.toLowerCase())
export const passwordSchema = z
  .string()
  .refine(
    (value) =>
      [...value].length >= 15 &&
      [...value].length <= 256 &&
      Buffer.byteLength(value, 'utf8') <= 1024,
    'Use 15 to 256 characters (up to 1024 UTF-8 bytes).',
  )
export const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((value) =>
    [...value].every((character) => {
      const code = character.codePointAt(0)!
      return code >= 32 && code !== 127
    }),
  )
export const opaqueToken = () => randomBytes(32).toString('base64url')
export const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex')
export function equalSecret(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
export async function hashPassword(value: string) {
  return argon2.hash(value, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  })
}
export async function verifyPassword(hash: string, value: string) {
  try {
    return await argon2.verify(hash, value)
  } catch {
    return false
  }
}

/** Process-local throttling; production needs a shared store and edge controls. */
export function createLimiter(max: number, windowMs: number) {
  const entries = new Map<string, { count: number; until: number }>()
  return (key: string) => {
    const now = Date.now()
    for (const [k, v] of entries) if (v.until <= now) entries.delete(k)
    const found = entries.get(key)
    if (!found) {
      if (entries.size >= 10000) return false
      entries.set(key, { count: 1, until: now + windowMs })
      return true
    }
    found.count++
    return found.count <= max
  }
}
