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
  return response.json() as Promise<T>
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
