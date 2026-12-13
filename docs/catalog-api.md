# Catalog API

All prices are integer PHP centavos: `149000` represents PHP 1,490. Public products must be active, published no later than the request time, in an active category, and have at least one active variant. Out-of-stock products remain visible; missing inventory is unavailable. Exact inventory quantities and internal status are not returned.

## Endpoints

- `GET /api/products` returns `{ "data": [...], "pagination": { "page": 1, "limit": 12, "total": 1, "totalPages": 1 } }`. Each item includes name, slug, price, currency, category, product type, first image (or null), and overall availability.
- `GET /api/products/filters` returns public categories, types, colors, sizes, and `{ "price": { "min": 79000, "max": 249000 }, "currency": "PHP" }`. Price bounds are null if the catalog is empty.
- `GET /api/products/:slug` returns `{ "data": { "name": "Cotton Shirt", "slug": "cotton-shirt", "price": 149000, "currency": "PHP", ... } }`. Details include description, materials, care instructions, ordered images, colors, ordered sizes, variants and availability. Each variant identifies its color and size; no stock count is returned. Hidden and unknown products return 404.
- `GET /api/categories` returns `{ "data": [{ "name": "Women", "slug": "women" }] }` for categories with public products.

Seed image paths correspond to the storefront’s bundled product photography; the image path is still supplied by the API.

## Listing parameters

`q` searches product names case-insensitively as a literal substring (1–100 characters); `%`, `_`, and backslash are treated as ordinary characters. `category`, `type`, and `color` are lowercase slugs; `size` is a size code. `minPrice` and `maxPrice` are non-negative integer centavos from 0 through 2147483647; the minimum cannot exceed the maximum. `inStock` accepts `true` or `false`; when supplied, color, size and stock must all match the same active variant. `false` matches a variant with zero or missing inventory.

`sort` is `newest` (default), `price_asc`, `price_desc`, or `name_asc`; a stable ID breaks ties. `page` defaults to 1 and is limited to 100000; `limit` defaults to 12 and is limited to 48. A valid search with no matches returns an empty array and zero total pages. Unknown parameters, repeated scalar values, invalid values and invalid slugs return HTTP 400 with `{ "error": "Invalid input" }`.

Example: `GET /api/products?category=women&color=ink&inStock=true&sort=price_asc&page=1&limit=12`. Unexpected server errors return generic JSON and do not expose database details.

## Guest shopping endpoints

- `POST /api/cart/validate` accepts `{ "lines": [{ "variantId": "…", "quantity": 1 }] }`, with at most 50 unique variant IDs and quantities from 1 to 20. It returns ordered line statuses (`available`, `insufficient`, or `unavailable`), public product and variant details where visible, integer-centavo line totals and subtotal, and `currency: "PHP"`. Only fully available lines contribute to the confirmed subtotal; insufficient and unavailable lines are excluded. Unavailable items reveal no internal status. Prices and stock are checked against the current database; validation does not reserve or change inventory.
- `POST /api/wishlist/products` accepts `{ "slugs": ["cotton-shirt"] }` with at most 100 unique slugs and returns a `data` array of visible catalog products. Missing or hidden products are omitted.

Both endpoints reject invalid shapes, unknown properties, and duplicate identifiers with HTTP 400.
