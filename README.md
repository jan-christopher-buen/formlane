# Formlane

Formlane is a fashion e-commerce application in development, designed as a portfolio project to demonstrate a maintainable full-stack architecture. The application pairs a responsive fashion storefront with a catalog API and relational database.

## Current status

The storefront includes collections, search, filters, sorting, pagination, product galleries, and variant availability. The catalog API, PostgreSQL migrations, development seed data, automated tests, and CI are included. Guest shopping, customer accounts, account synchronization, sandbox checkout, and customer order history are included. The administrator dashboard and product management API are included; management interfaces and production deployment remain planned. No real payments are processed.

## Stack

- React, TypeScript, Vite, and CSS Modules
- Node.js 24 LTS, Express, and Prisma
- PostgreSQL and Docker Compose
- Vitest, React Testing Library, and Supertest

## Local setup

Prerequisites: Node.js 24 LTS, npm, and either PostgreSQL or Docker with Compose. Run `npm ci` and copy `apps/api/.env.example` to `apps/api/.env`. Optionally copy `apps/web/.env.example` to `apps/web/.env` to change the API proxy target.

### Native PostgreSQL

With a local PostgreSQL server listening on port 5432, use separate development and test roles and databases. First check that the names below are unused:

```bash
sudo -u postgres psql -d postgres -c "SELECT rolname FROM pg_roles WHERE rolname IN ('formlane_dev', 'formlane_test')"
sudo -u postgres psql -d postgres -c "SELECT datname FROM pg_database WHERE datname IN ('formlane_dev', 'formlane_test')"
```

If any names already exist, inspect them before proceeding; do not overwrite them. Otherwise, open `sudo -u postgres psql -d postgres` and run:

```sql
CREATE ROLE formlane_dev LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE formlane_test LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE DATABASE formlane_dev OWNER formlane_dev;
CREATE DATABASE formlane_test OWNER formlane_test;
REVOKE ALL ON DATABASE formlane_dev FROM PUBLIC;
REVOKE ALL ON DATABASE formlane_test FROM PUBLIC;
\password formlane_dev
\password formlane_test
\quit
```

Use different passwords at the interactive prompts. Set `DATABASE_URL` in `apps/api/.env` to `postgresql://formlane_dev:<password>@127.0.0.1:5432/formlane_dev?schema=public`. Copy `apps/api/.env.test.example` to `apps/api/.env.test` and use a separately created disposable database for `TEST_DATABASE_URL`; the persistent `formlane_test` database is not an integration-test target. URL-encode special characters in passwords. These files are ignored by Git and should remain private.

### Docker Compose

Compose binds both database ports to 127.0.0.1 only. With ports 5432 and 5433 available, run `docker compose up -d --wait`. The development example URL works with Compose; the test example URL targets its separate test container. Copy `apps/api/.env.test.example` to `apps/api/.env.test`. Do not start Compose on port 5432 while native PostgreSQL is using it.

### Run the application

Run `npm run db:generate`, `npm run db:migrate`, and `npm run db:seed`, then `npm run dev`. Migrations use `prisma migrate deploy` and do not require a shadow database. The seed is limited to local development databases and can be run repeatedly; it inserts missing seed products but leaves existing product content, variants, image metadata and inventory unchanged. Open the Vite URL shown in the terminal (normally http://localhost:5173); the API runs on port 3001. Both servers bind to loopback by default. To permit external development access intentionally, set `HOST=0.0.0.0` for the API and run `npm run dev -w @formlane/web -- --host 0.0.0.0` for Vite; restrict access appropriately. The API health endpoint reports process health, not database health.

To run the integration test, load the development and test environment files into your shell and run:

```bash
set -a
. apps/api/.env
. apps/api/.env.test
set +a
npm run test:integration
```

Both `DATABASE_URL` and `TEST_DATABASE_URL` must be valid PostgreSQL URLs with explicit hosts and the public schema. Write-capable test operations require a loopback test host. The test URL must name a disposable database matching `formlane_test_disposable_` followed by 8–32 lowercase letters or digits, while the development URL must name a different database; only a single `schema` query parameter is supported. The integration command validates the target, verifies the connected database name, applies migrations, and runs tests using scoped fixtures. Ledger-backed fixtures remain until the disposable database is destroyed. The name guard does not itself prove that a database is disposable; use a separate temporary instance or the Compose test service. These checks do not prove server identity or role permissions: use dedicated credentials and database access controls as described above. Avoid sourcing environment files from untrusted sources.

### Local email capture

For account verification and password recovery, run a local SMTP capture service such as Mailpit on `127.0.0.1:1025` and open its local web inbox. Set `APP_BASE_URL` to the exact storefront origin, normally `http://localhost:5173`; see `apps/api/.env.example` for the local SMTP settings. Mail is restricted to loopback outside production. Register with a test-only address, open the captured verification link, and enter the password chosen during registration to establish email ownership. Reset links are also delivered to the local inbox. Do not use real customer addresses or expose the inbox to a network. Docker is optional: Mailpit can run as a local executable.

Email transport is intentionally disabled in production until an authenticated, TLS-protected delivery provider and operational controls are implemented. Process-local abuse limits do not coordinate across instances. This project has not undergone an independent security review and is not ready for production deployment.

## Scripts

Run from the repository root:

- `npm run dev` starts the API and web development servers.
- `npm run build`, `npm run lint`, and `npm run typecheck` validate production builds and code.
- `npm test` runs unit tests without external services.
- `npm run format` and `npm run format:check` apply or check formatting.
- `npm run db:generate` generates the Prisma client.
- `npm run db:migrate` applies committed migrations to the configured database; `npm run db:seed` populates local development data.
- `npm run db:migrate:test` validates the isolated test target and applies migrations.
- `npm run test:integration` runs the database connectivity test using `TEST_DATABASE_URL`; see the setup instructions above.

Optimized catalog and editorial photography is included. Some catalog colors do not have separate photography. See the [catalog API](docs/catalog-api.md), [checkout API](docs/checkout-api.md), [requirements](docs/requirements.md) and [architecture](docs/architecture.md) for scope and design decisions.

## Guest shopping

Save products to a guest wishlist and add available color and size variants to the shopping bag. Guest shopping data is kept in versioned browser storage. Signed-in customers use account-scoped server storage. Clearing browser data removes it; if storage is unavailable, the storefront displays a warning. Wishlist and bag updates synchronize between tabs.

The bag supports up to 50 distinct variant lines and 20 units per line; the wishlist supports up to 100 products. The API validates the current product price and available quantity without disclosing stock counts or modifying inventory. Only fully available lines contribute to the confirmed subtotal; requested quantities remain unchanged when stock is insufficient. Availability is a snapshot, not a reservation: checkout rechecks stock and prices. Sandbox orders deduct inventory only when committed; no real payment is taken.

## Customer accounts and device items

Customers can create an account, verify their email, sign in, update their name, and change or reset their password. Signed-in wishlist and bag data is stored with the account. When device items exist after sign-in, the review page shows both collections before an explicit combine action. Wishlist products are deduplicated and matching bag quantities are added; limits and current availability are checked before import. Choosing **Decide later** leaves device items on the browser and the review remains available from the account page.

Imports use a customer-scoped idempotency key and an account version to prevent duplicate retries and reject stale previews. Device data is removed only after successful confirmation and only if it has not changed since the preview. Interrupted or conflicting imports preserve device data. On a shared device, signing out does not copy account data into guest storage; pending guest items remain on that device. Pending retry records are kept separately per account, so another customer can review device items without seeing the previous account’s data. If device items change or an import response is lost, the original customer can retry the earlier attempt and explicitly resolve overlapping items; unrelated newer device items are retained.

## Image optimization

Production WebP images are committed under `apps/web/public/images`. To regenerate them from the original source set, run `node apps/web/scripts/optimize-images.mjs /path/to/formlane-assets`. The source mapping is maintained in `apps/web/scripts/image-sources.json`; Sharp is a development-only dependency. The script produces responsive sizes without enlarging originals and updates the local image manifest. Original files are not required to run or build the application.

For production hosting, configure the web server to serve `index.html` for storefront routes and proxy `/api` to the API.

## Sandbox checkout and orders

Verified customers can review their account bag, enter a delivery address, apply an eligible discount, and place a simulated order. Standard delivery is ₱120, or free for merchandise subtotals of at least ₱2,000 before discounts. WELCOME10 discounts merchandise by 10% once per customer. Prices and stock are verified by the server; an order does not collect or process payment. Customers can revisit their own order snapshots from My orders.

If a submission is interrupted, checkout checks its customer-scoped key. A customer may explicitly cancel an unresolved attempt; the server records that decision before allowing a new checkout, so a delayed request cannot create an order. Personal delivery details are not stored in browser local storage.

## Administrator access

Administrator access is granted only to an existing verified account. There are no default administrator credentials or public administrator registration. With the local development database configured and migrations applied, run the following in an interactive terminal:

```bash
npm run admin:role -w @formlane/api -- grant
```

Enter the verified account email at the prompt and type `grant` to confirm. To revoke access, run the same command with `revoke` and confirm `revoke`. The command accepts no password and is restricted to an explicitly configured loopback development database; it does not create accounts. Role changes and their activity records commit together. Revoked roles are checked against the database on protected requests. Protect database credentials and limit local database access: a database owner can change roles or alter audit protections directly.

The administrator activity endpoint is `GET /api/auth/admin/activity?page=1&limit=20`. It requires an authenticated administrator session and returns paginated, sanitized entries. The dashboard and product management API are available; the product management UI and other management operations remain planned. See [administrator product API](docs/admin-products-api.md) for endpoints and migration prerequisites.
