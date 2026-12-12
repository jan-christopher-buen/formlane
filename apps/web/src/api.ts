import { z } from 'zod'

export type Color = { name: string; slug: string; hex: string }
export type Size = { name: string; code: string }
export type Product = {
  name: string
  slug: string
  price: number
  currency: string
  image: { path: string; alt: string } | null
  available: boolean
  category: { name: string; slug: string }
  productType: { name: string; slug: string }
}
export type Detail = Omit<Product, 'image'> & {
  description: string
  materials: string
  careInstructions: string
  images: { path: string; alt: string; color: string | null }[]
  colors: Color[]
  sizes: Size[]
  variants: { id: string; color: Color; size: Size; available: boolean }[]
}
export type Listing = {
  data: Product[]
  pagination: { page: number; limit: number; total: number; totalPages: number }
}
export type Filters = {
  categories: { name: string; slug: string }[]
  types: { name: string; slug: string }[]
  colors: Color[]
  sizes: Size[]
}
export async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal })
  if (!response.ok)
    throw new Error(response.status === 404 ? 'not-found' : 'request-failed')
  const body: unknown = await response.json()
  const schema = path.includes('/filters')
    ? filtersSchema
    : /\/api\/products\//.test(path)
      ? detailSchema
      : listingSchema
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new Error('invalid-response')
  return parsed.data as T
}
export const price = (centavos: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: centavos % 100 ? 2 : 0,
  }).format(centavos / 100)

/** Convert shopper-facing peso inputs into the API's centavo parameters. */
export function filterQuery(values: FormData): URLSearchParams {
  const query = new URLSearchParams()
  for (const [key, value] of values) {
    if (typeof value !== 'string' || !value.trim()) continue
    query.set(
      key,
      key === 'minPrice' || key === 'maxPrice'
        ? String(Math.round(Number(value) * 100))
        : value,
    )
  }
  return query
}

const named = z.object({ name: z.string(), slug: z.string() })
const colorSchema = named.extend({ hex: z.string() })
const sizeSchema = z.object({ name: z.string(), code: z.string() })
const imageSchema = z.object({ path: z.string(), alt: z.string() })
const productSchema = named.extend({
  price: z.number().int().nonnegative(),
  currency: z.string(),
  image: imageSchema.nullable(),
  available: z.boolean(),
  category: named,
  productType: named,
})
const listingSchema = z.object({
  data: z.array(productSchema),
  pagination: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
  }),
})
const filtersSchema = z.object({
  categories: z.array(named),
  types: z.array(named),
  colors: z.array(colorSchema),
  sizes: z.array(sizeSchema),
})
const detailSchema = z.object({
  data: productSchema.omit({ image: true }).extend({
    description: z.string(),
    materials: z.string(),
    careInstructions: z.string(),
    images: z.array(imageSchema.extend({ color: z.string().nullable() })),
    colors: z.array(colorSchema),
    sizes: z.array(sizeSchema),
    variants: z.array(
      z.object({
        id: z.string(),
        color: colorSchema,
        size: sizeSchema,
        available: z.boolean(),
      }),
    ),
  }),
})

/** Accept only valid, unambiguous catalog parameters from the address bar. */
export function catalogQuery(params: URLSearchParams): URLSearchParams {
  const result = new URLSearchParams()
  for (const key of [
    'q',
    'category',
    'type',
    'color',
    'size',
    'minPrice',
    'maxPrice',
    'inStock',
    'sort',
    'page',
    'limit',
  ]) {
    const values = params.getAll(key)
    if (values.length !== 1) continue
    const value = values[0]!.trim()
    let valid: boolean
    if (key === 'q') valid = value.length > 0 && value.length <= 100
    else if (['category', 'type', 'color'].includes(key))
      valid = value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
    else if (key === 'size')
      valid = value.length <= 40 && /^[A-Za-z0-9-]+$/.test(value)
    else if (['page', 'limit', 'minPrice', 'maxPrice'].includes(key)) {
      const n = Number(value)
      valid =
        /^(0|[1-9]\d*)$/.test(value) &&
        Number.isSafeInteger(n) &&
        n <= (key === 'page' ? 100000 : key === 'limit' ? 48 : 2147483647) &&
        (!['page', 'limit'].includes(key) || n >= 1)
    } else if (key === 'inStock') valid = ['true', 'false'].includes(value)
    else
      valid = ['newest', 'price_asc', 'price_desc', 'name_asc'].includes(value)
    if (valid) result.set(key, value)
  }
  if (
    result.has('minPrice') &&
    result.has('maxPrice') &&
    Number(result.get('minPrice')) > Number(result.get('maxPrice'))
  ) {
    result.delete('minPrice')
    result.delete('maxPrice')
  }
  return result
}
