# Customer account API

Account endpoints are served under `/api/auth` through the same origin as the storefront. Sensitive responses use `Cache-Control: no-store`. Fetch `GET /csrf` before a mutation and send its `csrfToken` as `X-CSRF-Token`, along with the cookie and the exact configured `Origin`. The session cookie, not a client-supplied customer identifier, determines ownership. The optional `X-Formlane-Account` is a stale-client precondition and does not grant access.

| Method and path             | Input                                | Behavior                                                                           |
| --------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------- |
| `POST /register`            | `firstName`, `email`, `password`     | Starts a pending registration and sends a verification link when eligible.         |
| `POST /resend-verification` | `email`                              | Rotates a pending verification link.                                               |
| `POST /verify-email`        | `token`, `password`                  | Atomically verifies ownership and the originally chosen password.                  |
| `POST /login`               | `email`, `password`                  | Authenticates and rotates the session.                                             |
| `GET /session`              | —                                    | Returns the current customer or null.                                              |
| `POST /logout`              | `{}`                                 | Revokes the current session.                                                       |
| `POST /forgot-password`     | `email`                              | Sends a reset link when eligible.                                                  |
| `POST /reset-password`      | `token`, `password`                  | Consumes a reset token and revokes existing sessions.                              |
| `POST /change-password`     | `currentPassword`, `password`        | Changes the password and revokes sessions.                                         |
| `PATCH /profile`            | `firstName`                          | Updates the authenticated customer's name.                                         |
| `GET /shopping`             | —                                    | Returns the account wishlist, cart and version.                                    |
| `POST /shopping/wishlist`   | `slug`, `action` (`add` or `remove`) | Changes a saved product.                                                           |
| `POST /shopping/cart`       | `variantId`, `action`                | Adds, decrements, sets, or removes a variant; `set` also requires `quantity`.      |
| `POST /shopping/preview`    | `wishlist`, `cart`                   | Returns account and device items, conflicts, and a current quote.                  |
| `POST /shopping/combine`    | `guest`, `version`, `key`            | Applies an idempotent transactional import if the preview version remains current. |

`wishlist` is an array of product slugs; `cart` is an array of `{ variantId, quantity }`. Cart limits are 50 variants and 20 units per variant; the wishlist limit is 100 products. Prices and availability are server-authoritative snapshots. No endpoint reserves or deducts inventory. Registration and recovery responses are generic to reduce account enumeration. Authenticated endpoint access is scoped server-side to the session owner.
