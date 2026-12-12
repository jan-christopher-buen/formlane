# Architecture

## System and boundaries

The npm workspace separates `apps/web`, a React/Vite client, from `apps/api`, an Express service. The browser calls `/api/health`; Vite proxies `/api` to the API during development. Express owns HTTP handling and validation, while Prisma provides a typed boundary to PostgreSQL. The API health route is intentionally independent of the database. Configuration is validated at startup; no business domain has been modeled yet.

## Technology choices and data flow

TypeScript strict mode supports early feedback across both applications. React and CSS Modules provide a component-oriented, locally scoped UI. Express keeps the HTTP layer small; Prisma and PostgreSQL provide a future relational persistence layer; Prisma 7 uses the PostgreSQL driver adapter and a separate CLI configuration. Requests reach the Express middleware, route handler, and centralized error handler; future domain services should sit between routes and persistence as needed. A separate startup module owns the listener and shutdown lifecycle.

## Database strategy

Compose provides a persistent development database and a separate ephemeral test database on loopback-only ports. The API and Vite also bind to loopback by default. Native PostgreSQL can instead host separate development and test databases with distinct roles and credentials; public database access is revoked. Prisma generates a client from the schema; no speculative models or migrations are included. Integration tests require explicit, unambiguous PostgreSQL development and test URLs, reject `formlane_test` as the development database, and verify the connected database name with a read-only query. These checks do not establish server identity or enforce privileges; database roles and access controls remain necessary. Future destructive tests must use stronger isolation and safeguards before they are introduced.

## Security

Helmet sets security headers, JSON bodies have an explicit limit, and errors return generic responses. Environment files are excluded from version control; example credentials are local-only. Future work must enforce authorization on the server, protect secrets, validate all input, and address session security, abuse prevention, and payment responsibilities.

## Testing and deployment

Vitest unit tests isolate the web and API from external services; Supertest exercises HTTP behavior and React Testing Library checks user-visible states. A separate Prisma integration test checks PostgreSQL connectivity. CI runs checks and builds with an isolated PostgreSQL service. Production deployment will need managed secrets, migrations, TLS, monitoring, backups, database connectivity, and a deliberate frontend/API routing strategy; no deployment is configured yet.

## Dependency advisory

The current Prisma CLI dependency includes `@prisma/config` and `effect`, which npm reports as affected by [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw), a regular-expression denial of service issue. Both the full and production-only npm audits report the dependency path because Prisma is also an optional peer of the client. Prisma CLI 7.10.1 pins effect 3.20.0, so normal dependency resolution cannot select the patched 3.22.1. Prisma runs as a development and build-time CLI; application request handlers do not invoke its configuration parser or pass it request input. The production-only audit also reports this path because the CLI is an optional client peer, so deployment packaging must be checked separately. Avoid untrusted Prisma configuration input and exclude development tooling from production deployments where possible. Exposure and exploitability depend on how the CLI is used; the advisory remains unresolved. Track upstream fixes and reassess the lockfile when a compatible patched Prisma release is available.
