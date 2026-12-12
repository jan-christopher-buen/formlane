# Architecture

## System and boundaries

The npm workspace separates `apps/web`, a React/Vite client, from `apps/api`, an Express service. The browser calls `/api/health`; Vite proxies `/api` to the API during development. Express owns HTTP handling and validation, while Prisma provides a typed boundary to PostgreSQL. The API health route is intentionally independent of the database. Configuration is validated at startup; no business domain has been modeled yet.

## Technology choices and data flow

TypeScript strict mode supports early feedback across both applications. React and CSS Modules provide a component-oriented, locally scoped UI. Express keeps the HTTP layer small; Prisma and PostgreSQL provide a future relational persistence layer. Requests reach the Express middleware, route handler, and centralized error handler; future domain services should sit between routes and persistence as needed. A separate startup module owns the listener and shutdown lifecycle.

## Database strategy

Compose provides a persistent development database and a separate ephemeral test database on different ports. Prisma generates a client from the schema; no speculative models or migrations are included. Integration tests require `TEST_DATABASE_URL` for a database named `formlane_test`, reject the configured development URL, and currently perform only a read-only query. Future destructive tests must use stronger isolation and safeguards before they are introduced.

## Security

Helmet sets security headers, JSON bodies have an explicit limit, and errors return generic responses. Environment files are excluded from version control; example credentials are local-only. Future work must enforce authorization on the server, protect secrets, validate all input, and address session security, abuse prevention, and payment responsibilities.

## Testing and deployment

Vitest unit tests isolate the web and API from external services; Supertest exercises HTTP behavior and React Testing Library checks user-visible states. A separate Prisma integration test checks PostgreSQL connectivity. CI runs checks and builds with an isolated PostgreSQL service. Production deployment will need managed secrets, migrations, TLS, monitoring, backups, database connectivity, and a deliberate frontend/API routing strategy; no deployment is configured yet.
