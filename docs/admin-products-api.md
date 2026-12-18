# Administrator product API

All routes are under `/api/auth/admin`, require a verified administrator session, and recheck authorization inside the database transaction. Mutations use the existing same-origin and CSRF protections. JSON inputs are strict; invalid input returns 400, missing or revoked sessions 401, valid non-admin sessions 403, missing resources 404, stale versions, duplicate SKUs or color/size combinations and conflicting references 409, and an incomplete product on publication 422. No delete, upload or stock adjustment endpoint is provided.

- `GET /products` supports `q` (name), `category` (category ID), `status` (`DRAFT`, `ACTIVE`, `ARCHIVED`), `sort` (`newest`, `name_asc`, `price_asc`, `price_desc`), `page` and `limit` (1–50). The result includes consistent page rows and count.
- `GET /products/:id` returns the product, category, type, images, all variants, current inventory quantities and versions.
- `POST /products` creates a draft. Supply `name`, `categoryId`, `productTypeId` and integer `price` in centavos (1–2,147,483,647); `description`, `materials` and `careInstructions` are optional. A unique slug is generated automatically and remains stable when the name changes.
- `PATCH /products/:id` takes the current product `version` and any editable fields above. Client-supplied image paths are rejected.
- `POST /products/:id/publish`, `/archive` and `/restore` each take `{ "version": number }`. Only drafts can be published, and only archived products can be restored. Restoration returns to draft. Publication requires an active category, nonempty name, description, materials and care instructions, positive price, a primary image with alt text, and at least one active variant. Edits to active products must preserve these requirements.
- `POST /products/:id/variants` takes `productVersion`, `sku`, `colorId`, `sizeId` and optional `active`. It creates zero inventory. `PATCH /products/:id/variants/:variantId` takes `productVersion`, variant `version` and optional `sku`, `colorId`, `sizeId` or `active`. Both operations advance the product version. Deactivating the final active variant of a published product is rejected.

SKUs are trimmed, uppercased and limited to ASCII letters, digits, period, underscore and hyphen; the first character must be alphanumeric. Database indexes reject normalized SKU collisions and duplicate product/color/size combinations, including concurrent requests. Version checks and customer/session, category, product and variant locking prevent stale writes and coordinate with checkout. A concurrent conflict requires refreshing the product before retrying. Existing inventory is never edited by these endpoints, and order item names, SKUs, prices and other snapshots remain unchanged.

Each successful mutation writes a constrained, non-sensitive product or variant event in the same transaction. `GET /api/auth/admin/activity?scope=all` includes these events; the default `scope=roles` keeps the existing activity screen compatible until it supports new event types.

## Migration prerequisites

The new migrations add catalog versions, triggers and normalized SKU indexes; they do not remove catalog data. Before applying them to a non-disposable database, take and verify a restorable backup using the environment owner's backup procedure (see [local backup and recovery](local-database-backup.md) for dedicated local targets) and check for legacy normalized SKU collisions:

```sql
SELECT upper(regexp_replace("sku", '^[[:space:]]+|[[:space:]]+$', '', 'g')) AS normalized, count(*)
FROM "ProductVariant"
GROUP BY 1 HAVING count(*) > 1;
```

Resolve collisions without losing historical order snapshots before migrating. This repository does not define a production backup procedure. Do not apply them to a shared or live database without the appropriate backup and change process.

Catalog identifiers accept generated CUIDs and bounded deterministic seed IDs for the appropriate entity (product, variant, category, type, color or size). Administrator actor IDs remain CUIDs. Existing identifiers and references are preserved.

## Product images

`POST /products/:id/images` accepts multipart data: `version`, `metadata` (a JSON array of `{ "alt": "...", "colorId": null }` objects), and one or two `images` files in the same order. Each file is limited to 10 MiB; the request limit is 20 MiB plus 16 KiB of multipart overhead. The endpoint accepts JPEG, PNG and WebP, validates and processes file contents, and attaches the results atomically. Two uploads may be in progress per API process. Alt text is required; a non-null color must occur on a variant of the product.

`PUT /products/:id/images` takes `{ "version": number, "images": [{ "id": "...", "alt": "...", "colorId": null }] }`. The ordered list selects the primary image first; omit an image to remove it. IDs must belong to the product. To replace an image in place, include its `replaceId` in the corresponding upload metadata entry; its existing position is preserved. Active products must retain a primary image. Both endpoints recheck administrator authorization and product version and write an activity event. Product image metadata keeps its verified storage reference in the existing `path` column; no migration is needed. Bundled assets are retained, and removing metadata never deletes an asset.

Uploaded derivatives are served from `/api/product-images/:key/{400,800,1600}.webp` after a database visibility check. Public access requires a currently eligible published product. A verified administrator may preview attached draft or archived images; a verified customer may access their own historical order image. Unknown, staged, unreferenced and missing files return 404. Responses are private and non-cacheable so every request rechecks visibility. Configure `IMAGE_STORAGE_ROOT` outside the repository or use the local default. Do not place the directory under a web server's public root. Back up image storage together with the database; either backup alone is insufficient for recovery.

Interrupted uploads and ambiguous transaction failures can leave unreferenced files. With all upload writers stopped, `npx tsx scripts/image-orphans.ts` from `apps/api` reports storage keys older than 24 hours that are not referenced by product images or order snapshots. The command never deletes files. Treat its output as candidates, investigate in-flight work and backups, and repeat reference checks before any separately authorized manual cleanup. Never remove a referenced key or bundled image.

The protected `GET /api/auth/admin/product-metadata` returns category and product-type IDs and names, colors with their hex values, and sizes with their codes for the administrator editor. The product list includes `_count.variants`. Both reads recheck administrator authorization and use a consistent transaction snapshot. The administrator editor supports image and variant management after a draft is created. Product details remain in the editor while independent mutations update the product version. New drafts need images and an active variant before publication; inventory is read-only.
