import { z } from 'zod'

const addressText = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine(
    (value) =>
      [...value].every((character) => {
        const code = character.codePointAt(0)!
        return code >= 32 && code !== 127
      }),
    'Enter a valid address.',
  )

export const deliveryAddressSchema = z
  .object({
    fullName: addressText,
    mobile: z
      .string()
      .trim()
      .max(24)
      .refine(
        (value) => /^(?:\+63|63|0)9\d{9}$/.test(value.replace(/[\s-]/g, '')),
        'Enter a valid Philippine mobile number.',
      ),
    street: addressText,
    barangay: addressText,
    city: addressText,
    region: addressText,
    postalCode: z
      .string()
      .trim()
      .regex(/^\d{4}$/, 'Enter a four-digit postal code.'),
  })
  .strict()
