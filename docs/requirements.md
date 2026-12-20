# Product requirements

## Overview and objectives

Formlane aims to offer a clear, responsive fashion shopping experience while giving a retailer tools to manage a reliable catalog and fulfil orders. The project also demonstrates maintainable full-stack engineering. Success should be measured through usable shopping flows, accurate stock and order records, and an accessible experience; specific commercial targets remain to be decided.

## Roles

- Customers discover products, select variants, save items, purchase, and review their orders.
- Administrators manage products, variants, inventory, discounts, and orders.

## Functional requirements and stories

- As a customer, I can browse and search a product catalog and view product details so I can find suitable items.
- As a customer, I can choose available size and color variants, manage a cart and wishlist, and authenticate to retain my information.
- As a customer, I can apply eligible discounts, complete a sandbox checkout, and view order status.
- As an administrator, I can manage catalog entries, variant inventory, discounts, and orders through access-controlled tools.

## Non-functional requirements

The application should be responsive, keyboard accessible, maintainable, and testable. Private data and credentials must be protected, access must be enforced server-side, and failures should not disclose internal details. Inventory and order updates must preserve consistency. Performance, availability, privacy, and accessibility targets need agreement before release.

## Acceptance criteria

- A visitor can browse the storefront and public catalog on mobile and desktop, including search and product availability.
- `GET /api/health` returns HTTP 200 with `{"status":"ok"}`; an unknown route returns JSON with HTTP 404.
- Unit tests run without a database; database integration tests use a separate test database.
- A verified customer can select an in-stock variant, complete a sandbox order, and review owned order history; administrator dashboard analytics, activity retrieval, product and inventory management, and order management APIs are available; order and discount management interfaces remain planned.

## Scope and roadmap

1. Workspace, API, database configuration, tests, and documentation (complete).
2. Catalog, variants, and inventory (read-only API complete).
3. Responsive storefront and product discovery (complete).
4. Guest wishlist and shopping bag with read-only inventory validation (complete).
5. Authentication and account synchronization (implemented).
6. Sandbox checkout, discounts, and customer orders (implemented).
7. Administrator dashboard and product management include product details, lifecycle, images and variants; inventory adjustments are available through protected APIs; the inventory UI, other tools and deployment remain planned.

The MVP excludes real payment processing, live fulfillment integrations, and production deployment until explicitly planned. Sandbox checkout does not process payments.

## Assumptions and open decisions

The initial product is assumed to serve one retailer. The sandbox uses Philippine pesos, standard shipping, WELCOME10, and no inventory reservation. Decisions remain on tax, returns, real payment providers, accessibility targets, data retention, and operational ownership. Roadmap order and measurable business goals are provisional.

Administrator order APIs support protected listing and details, versioned lifecycle transitions and atomic cancellation stock restoration. Cancelled orders retain their historical snapshots and discount redemption; they do not contribute to dashboard sales or eligible order counts. An order-management interface remains future work.
