# Formlane

Formlane is a fashion e-commerce application in development, designed as a portfolio project to demonstrate a maintainable full-stack architecture. The current milestone establishes the workspace and application foundation; the storefront and commerce features are planned, not yet implemented.

## Current status

The repository contains a responsive branded shell with API connectivity status, an Express health endpoint, PostgreSQL and Prisma configuration, automated tests, and CI. Product browsing, accounts, carts, checkout, orders, and administration are future work.

## Stack

- React, TypeScript, Vite, and CSS Modules
- Node.js 24 LTS, Express, and Prisma
- PostgreSQL and Docker Compose
- Vitest, React Testing Library, and Supertest

## Local setup

Prerequisites: Node.js 24 LTS, npm, and Docker with Compose.

1. Run `npm ci`.
2. Copy `apps/api/.env.example` to `apps/api/.env`. Optionally copy `apps/web/.env.example` to `apps/web/.env` to change the API proxy target.
3. Start PostgreSQL with `docker compose up -d --wait`.
4. Generate the Prisma client with `npm run db:generate`.
5. Start both applications with `npm run dev`. Open the Vite URL shown in the terminal (normally http://localhost:5173); the API runs on port 3001.

The database currently has no business models or migrations. The API health endpoint reports process health, not database health.

## Scripts

Run from the repository root:

- `npm run dev` starts the API and web development servers.
- `npm run build`, `npm run lint`, and `npm run typecheck` validate production builds and code.
- `npm test` runs unit tests without external services.
- `npm run format` and `npm run format:check` apply or check formatting.
- `npm run db:generate` generates the Prisma client.
- `TEST_DATABASE_URL=postgresql://formlane:formlane@localhost:5433/formlane_test?schema=public npm run test:integration` runs the database integration test against the isolated Compose test database. The test requires a database named `formlane_test` and performs only a read-only query.

See [requirements](docs/requirements.md) and [architecture](docs/architecture.md) for scope and design decisions.
