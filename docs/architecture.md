# Architecture

## System and boundaries

The npm workspace separates `apps/web`, a React/Vite client, from `apps/api`, an Express service. The storefront requests catalog data through `/api`; Vite proxies those requests to the API during development. Product photography is served as static optimized WebP assets. Express owns HTTP handling and validation, while Prisma provides a typed boundary to PostgreSQL. The API health route is intentionally independent of the database. Configuration is validated at startup. The catalog router validates input, queries PostgreSQL through a shared Prisma client, and maps explicit public response objects.

## Technology choices and data flow

TypeScript strict mode supports early feedback across both applications. React and CSS Modules provide a component-oriented, locally scoped UI. Express keeps the HTTP layer small; Prisma and PostgreSQL provide a future relational persistence layer; Prisma 7 uses the PostgreSQL driver adapter and a separate CLI configuration. Requests reach the Express middleware, route handler, and centralized error handler; future domain services should sit between routes and persistence as needed. A separate startup module owns the listener and shutdown lifecycle.

## Database strategy

Compose provides a persistent development database and a separate ephemeral test database on loopback-only ports. The API and Vite also bind to loopback by default. Native PostgreSQL can instead host separate development and test databases with distinct roles and credentials; public database access is revoked. Prisma generates a client from the schema, and committed migrations add the catalog tables and database constraints. Integration tests require explicit, unambiguous PostgreSQL development and test URLs with the public schema and a loopback test host, reject `formlane_test` as the development database, verify the connected database name, apply migrations and use per-run fixtures or rollback-only seed transactions. These checks do not establish server identity or enforce privileges; database roles and access controls remain necessary. Future destructive tests must use stronger isolation and safeguards before they are introduced.

## Security

Helmet sets security headers, JSON bodies have an explicit limit, and errors return generic responses. Environment files are excluded from version control; example credentials are local-only. Account authorization is enforced by the API; production operations still require a shared abuse-control service, a secure email provider, monitoring, and independent security assessment.

## Testing and deployment

Vitest unit tests isolate the web and API from external services; Supertest exercises HTTP behavior and React Testing Library checks user-visible states. Separate Prisma integration tests exercise catalog queries and PostgreSQL constraints against an isolated test database. CI runs checks and builds with an isolated PostgreSQL service. Production deployment will need managed secrets, migrations, TLS, monitoring, backups, database connectivity, and a deliberate frontend/API routing strategy; no deployment is configured yet.

## Dependency advisory

The current Prisma CLI dependency includes `@prisma/config` and `effect`, which npm reports as affected by [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw), a regular-expression denial of service issue. Both the full and production-only npm audits report the dependency path because Prisma is also an optional peer of the client. Prisma CLI 7.10.1 pins effect 3.20.0, so normal dependency resolution cannot select the patched 3.22.1. Prisma runs as a development and build-time CLI; application request handlers do not invoke its configuration parser or pass it request input. The production-only audit also reports this path because the CLI is an optional client peer, so deployment packaging must be checked separately. Avoid untrusted Prisma configuration input and exclude development tooling from production deployments where possible. Exposure and exploitability depend on how the CLI is used; the advisory remains unresolved. Track upstream fixes and reassess the lockfile when a compatible patched Prisma release is available.

## Catalog relationships

```mermaid
erDiagram
    Category ||--o{ Product : classifies
    ProductType ||--o{ Product : describes
    Product ||--o{ ProductVariant : has
    Color ||--o{ ProductVariant : identifies
    Size ||--o{ ProductVariant : identifies
    ProductVariant ||--o| Inventory : has
    Product ||--o{ ProductImage : illustrates
    Color o|--o{ ProductImage : associates
```

Variant stock is stored separately and is never exposed as an exact quantity in public catalog responses. Product prices are positive integer PHP centavos. Database checks enforce valid prices, non-negative inventory and hexadecimal colors.

The PostgreSQL driver has emitted a concurrent-query deprecation warning in integration runs. The installed path is `@prisma/adapter-pg@7.10.1` → `pg@8.23.1`; the emitting call site has not yet been confirmed with a trace. This warning could become an error with a future pg major release. Reproduce with `NODE_OPTIONS=--trace-deprecation npm run test:integration` against the isolated test database, identify the caller, and reassess Prisma and pg compatibility before upgrading pg. Do not suppress the warning.

## Guest shopping

Guest wishlist product slugs and cart variant identifiers with quantities are stored separately in versioned browser storage. Cross-tab storage events trigger a fresh read of the latest stored snapshot and are never written back as mutations. Local actions first read the latest snapshot before writing their result. Storage has no atomic cross-tab read-modify-write operation, so truly simultaneous writes can still resolve last-writer-wins; this is guest convenience rather than transactional synchronization. Authenticated shopping uses separate customer-scoped PostgreSQL records. The cart is revalidated after state changes and page restoration with cancellation of obsolete requests. Only server responses supply prices and availability. Storage is not an authoritative source of product data.

`POST /api/cart/validate` accepts at most 50 distinct `{ variantId, quantity }` lines, with quantities from 1 to 20. It performs a read-only batched lookup, applies catalog visibility rules, and returns current prices and availability without exact stock counts. Only fully available lines contribute to the confirmed subtotal; insufficient and unavailable lines remain visible and are excluded. A maximum unit price of 2,147,483,647 centavos, combined with these bounds, keeps line totals and subtotal within JavaScript's safe integer range. Missing and unavailable variants remain removable. Validation is a snapshot and does not reserve stock or guarantee checkout availability. `POST /api/wishlist/products` hydrates at most 100 distinct product slugs in one query. No guest cart, wishlist, or validation result is written to PostgreSQL.

## Customer authentication and synchronization

Email is normalized and unique in PostgreSQL. Registration remains pending until a single-use verification link and the originally chosen password are supplied together; the password confirmation prevents an attacker from preselecting credentials for another person’s email. Passwords use Argon2id with 19 MiB memory, two iterations, and one lane. Passwords must contain 15–256 Unicode characters and at most 1024 UTF-8 bytes; spaces are preserved. Verification and reset tokens are random and stored as SHA-256 hashes. Reset tokens expire after one hour, and pending verification expires after 24 hours. Mail links place tokens in URL fragments, and account responses use no-store and no-referrer headers.

Sessions use random opaque cookies with HttpOnly, SameSite=Strict, and production Secure attributes. Hashes are stored server-side; idle expiry is 24 hours and absolute expiry is 30 days. Logout, password reset, and password change revoke sessions. Mutations require both the configured origin and a double-submit CSRF token. The in-memory rate limiter is per process and must be replaced with shared controls for multi-instance deployment. The development mailer is restricted to loopback and production delivery is deliberately unconfigured.

Authenticated shopping mutations lock the customer and active session, enforce uniqueness and limits, and increment a shopping version. Review previews validate device items against the catalog. Combining requires the preview version and a customer-scoped idempotency key; a transaction writes both collections and the import record. Device data is retained until confirmed success and is never copied from an account on logout. Browser storage is not a transactional cross-tab database; simultaneous guest writes remain last-writer-wins. Retry records are scoped per account in browser storage, including support for records from the previous single-key format. Another account cannot use an earlier account’s retry key. If device data changes or a response is lost during an import, the original customer can retry the same idempotency key. After confirmation, overlapping device items require an explicit item-level choice to keep all as new or remove the previously combined amount; unrelated device items are preserved. A response arriving after account switching cannot clear device data. Authenticated 401 responses trigger session revalidation without replaying the failed mutation; network failures remain distinct from a confirmed signed-out session. The retained snapshot contains guest items, not private account shopping data.

Sandbox checkout revalidates a session-bound quotation and account cart inside an atomic transaction. Customer and session row locks serialize shopping changes and submissions; sorted catalog and inventory locks and conditional stock decrements prevent overselling. Customer-scoped keys and canonical request hashes recover committed orders before checking an emptied cart. Explicit abandonment acquires the same customer lock, checks for a completed order, and otherwise stores a durable customer-scoped tombstone. Any later submission with that key is rejected. Order items, delivery details, pricing, payment status and status history are stored as historical snapshots. The API exposes only the session owner’s orders. Preview does not reserve stock. See [checkout and order API](checkout-api.md).

## Administrator access and activity

Customers default to the `CUSTOMER` role, and public registration does not accept a role. An interactive, development-only command grants or revokes `ADMIN` on an existing verified account without accepting a password. An actual role change, deletion of all customer sessions, and the local provisioning activity share a transaction; unchanged roles preserve sessions. Login and provisioning lock the customer first, serializing session creation with role changes. Administrative requests reuse the session and HTTP protections, then use transaction-aware authorization to lock the customer before the session and recheck verification, expiry and role. Administrative mutations perform the same checks and write activity in the same transaction as the mutation.

Activity contains an actor identifier (or the local provisioner), a constrained action, resource type and identifier, timestamp, and a strictly validated non-sensitive summary. It never stores credentials or contact details. PostgreSQL rejects row updates and deletes; database owners retain the ability to alter these protections, so production requires separate privileges, audit retention, backups and monitoring. Logs are indexed by time and actor, and list results are deterministically ordered by creation time and identifier. Page rows and counts use sequential queries in a repeatable-read transaction; lock conflicts retry the complete authorization and read. Separate page requests can still observe different snapshots. Product and variant mutations record validated actions with empty summaries and no product content; the activity API exposes them through `scope=all`, while its default remains compatible with the role-only activity screen.

## Administrator dashboard

The protected dashboard and activity log reuse the customer session and the transaction-aware administrator role recheck. Dashboard reads run sequentially in a repeatable-read transaction with bounded retries for serialization conflicts, so sales, current inventory and recent orders share a snapshot. The response includes only the administrator ID and first name, aggregate values, limited recent order details, and limited stock details.

Sales dates use inclusive Asia/Manila calendar days (UTC+08:00) and a half-open UTC timestamp interval. The default is seven days including today; custom ranges are limited to 366 days. Sales and average use persisted final totals in integer centavos, exclude cancelled orders, and round averages to the nearest centavo. Recent orders include cancelled orders for visibility. Low stock counts active variants of active products with 1–5 units, while zero-stock variants are counted separately; these are current values regardless of the sales period. The chart supplies a textual daily table. The new order date/index supports the range filter and recent ordering. Product management is available through the administrator API; product management UI, stock adjustments, orders and discounts management remain planned.

## Administrator product management

Product drafts use the existing catalog entities and constrained integer-centavo prices. Category and type remain required by the existing schema; description, materials, care instructions, images and variants may be incomplete until publication. Publication and active-product edits enforce readiness. Archived products restore to draft for revalidation, and slugs never change after creation. Images are metadata references to existing local assets; file uploads and asset verification remain future work.

Every product and variant update increments a database version; writes require the version last read. Variant writes also advance the parent product version. Administrators lock the customer and session, then categories in ID order and the product before variants, consistent with checkout's catalog lock ordering. New variants receive zero stock, and existing inventory and order snapshots are preserved. Existing cart validation and checkout independently recheck product visibility, variant activation, category and stock; checkout locks these rows before committing. See [administrator product API](admin-products-api.md) for endpoints, migration preflight and backup requirements.

Seed ownership: the catalog seed inserts missing reference data and complete seed products. Once a product ID exists, its content, lifecycle state, variants, images and stock are administrator-owned; subsequent seeds do not overwrite or recreate any of them, even if a child was intentionally removed. Existing reference data is also left unchanged. Seed identifier or slug conflicts fail the transaction. To repair an incomplete existing product, use an explicit management workflow rather than rerunning the seed. The local development seed remains idempotent and never resets existing inventory.
