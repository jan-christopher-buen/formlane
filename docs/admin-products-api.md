# Administrator product API

All routes are under `/api/auth/admin`, require a verified administrator session, and recheck authorization inside the database transaction. Mutations use the existing same-origin and CSRF protections. JSON inputs are strict; invalid input returns 400, missing or revoked sessions 401, valid non-admin sessions 403, missing resources 404, stale versions, duplicate SKUs or color/size combinations and conflicting references 409, and an incomplete product on publication 422. No delete, upload or stock adjustment endpoint is provided.

- `GET /products` supports `q` (name), `category` (category ID), `status` (`DRAFT`, `ACTIVE`, `ARCHIVED`), `sort` (`newest`, `name_asc`, `price_asc`, `price_desc`), `page` and `limit` (1–50). The result includes consistent page rows and count.
- `GET /products/:id` returns the product, category, type, images, all variants, current inventory quantities and versions.
- `POST /products` creates a draft. Supply `name`, `categoryId`, `productTypeId` and integer `price` in centavos (1–2,147,483,647); `description`, `materials`, `careInstructions` and `images` are optional. A unique slug is generated automatically and remains stable when the name changes.
- `PATCH /products/:id` takes the current product `version` and any editable fields above. `images`, when supplied, replaces the image metadata array in order: each entry has a local `/images/...` `path`, nonempty `alt` and optional `colorId`. This registers metadata only; the API neither uploads nor verifies files.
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
