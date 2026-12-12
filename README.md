# Formlane

Formlane is a fashion e-commerce application in development, designed as a portfolio project to demonstrate a maintainable full-stack architecture. The current milestone provides a read-only product catalog API and relational database; the storefront and commerce features are planned, not yet implemented.

## Current status

The repository contains a responsive branded shell, a read-only catalog API with search and filtering, PostgreSQL migrations and development seed data, automated tests, and CI. The storefront, accounts, carts, checkout, orders, and administration are future work.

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

Use different passwords at the interactive prompts. Set `DATABASE_URL` in `apps/api/.env` to `postgresql://formlane_dev:<password>@127.0.0.1:5432/formlane_dev?schema=public`. Copy `apps/api/.env.test.example` to `apps/api/.env.test` and set `TEST_DATABASE_URL` to `postgresql://formlane_test:<password>@127.0.0.1:5432/formlane_test?schema=public`. URL-encode special characters in passwords. These files are ignored by Git and should remain private.

### Docker Compose

Compose binds both database ports to 127.0.0.1 only. With ports 5432 and 5433 available, run `docker compose up -d --wait`. The development example URL works with Compose; the test example URL targets its separate test container. Copy `apps/api/.env.test.example` to `apps/api/.env.test`. Do not start Compose on port 5432 while native PostgreSQL is using it.

### Run the application

Run `npm run db:generate`, `npm run db:migrate`, and `npm run db:seed`, then `npm run dev`. Migrations use `prisma migrate deploy` and do not require a shadow database. The seed is limited to local development databases and can be run repeatedly; it updates product descriptions, materials and care instructions for seed-owned products without resetting inventory. Open the Vite URL shown in the terminal (normally http://localhost:5173); the API runs on port 3001. Both servers bind to loopback by default. To permit external development access intentionally, set `HOST=0.0.0.0` for the API and run `npm run dev -w @formlane/web -- --host 0.0.0.0` for Vite; restrict access appropriately. The API health endpoint reports process health, not database health.

To run the integration test, load the development and test environment files into your shell and run:

```bash
set -a
. apps/api/.env
. apps/api/.env.test
set +a
npm run test:integration
```

Both `DATABASE_URL` and `TEST_DATABASE_URL` must be valid PostgreSQL URLs with explicit hosts and the public schema. Write-capable test operations require a loopback test host. The test URL must name `formlane_test`, while the development URL must name a different database; only a single `schema` query parameter is supported. The integration command validates the target, verifies the connected database name, applies migrations, and runs tests using scoped fixtures. These checks do not prove server identity or role permissions: use dedicated credentials and database access controls as described above. Avoid sourcing environment files from untrusted sources.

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

Image paths in seed data are conventions for future photography; image files are not included. See the [catalog API](docs/catalog-api.md), [requirements](docs/requirements.md) and [architecture](docs/architecture.md) for scope and design decisions.
