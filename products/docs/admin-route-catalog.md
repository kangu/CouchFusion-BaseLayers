# Products admin route catalog

Inventory for a consuming project's first admin integration. These routes already exist;
this document does not register new routes or change their URLs.

## Prefix policy

- Admin pages: `/admin/products` and descendants.
- Admin APIs: `/api/admin/products` and descendants.
- Project-wide proxy boundary: `/admin`, `/admin/*`, `/api/admin`, `/api/admin/*`.
- Proposed public shop API: `/api/shop/v1`, documented in [public-shop-api.md](public-shop-api.md).

Every new products administration endpoint must stay inside the admin API prefix,
including future imports, exports, uploads and bulk actions. No public aliases.
Keep orders under the products prefix: the separate orders layer has unrelated routes.
Prefix matching is independent of HTTP method; block all methods at the public proxy.

## Pages (GET)

| Path | Screen | API dependencies |
| --- | --- | --- |
| `/admin/products` | All products / Trash | Product and category lists |
| `/admin/products/new` | Add new product | Categories; create product |
| `/admin/products/:id` | Edit product | Product detail; categories; save/delete product |
| `/admin/products/categories` | Categories | Category list/create/update/delete |
| `/admin/products/orders` | Orders | Order list |
| `/admin/products/orders/new` | Add order | Product list; create order |
| `/admin/products/orders/:number` | Edit order | Order detail; products; save/delete order |

All seven pages declare the admin-workspace layout, auth and role-auth middleware,
and the admin role. Static routes such as `new`, `categories`, and `orders` are reserved;
`:number` is the internal order number, not the public checkout reference.

## API operations

Base path below: `/api/admin/products`. Every handler calls requireProductsAdmin first.
The session is currently read from AuthSession and its roles must include admin.

| Method | Suffix | Request | Success response / behavior |
| --- | --- | --- | --- |
| GET | (base) | status, search, category query | `{ products, counts }`; omits long descriptions |
| POST | (base) | Product editor fields | `{ product }`; server-generated identity |
| GET | `/:id` | Product ID | `{ product }` including loaded revision |
| PUT | `/:id` | Product editor fields and `_rev` | `{ product }`; includes trash/restore via status |
| DELETE | `/:id` | Product ID | `{ deleted: true }`; only already trashed products |
| GET | `/categories` | None | `{ categories }`; tree order, depth and product count |
| POST | `/categories` | Category fields | `{ category }` |
| PUT | `/categories/:id` | Category fields | `{ category }` |
| DELETE | `/categories/:id` | Category ID | `{ deleted: true }`; reparent children, remove product links |
| GET | `/orders` | status, search, product query | `{ orders, counts }`; order summaries |
| POST | `/orders` | Order editor fields | `{ order }`; stock follows requested admin status |
| GET | `/orders/:number` | Order number | `{ order }` including loaded revision |
| PUT | `/orders/:number` | Order editor fields, `_rev`, optional newNote | `{ order }`; updates stock and notes |
| DELETE | `/orders/:number` | Order number | `{ deleted: true }`; refuses orders holding stock |

Product list status: all, published, draft, trash. Order list status: all, pending,
processing, on-hold, completed, cancelled, refunded. Search is text; category/product
filters use IDs. Lists currently return all matches without pagination.

Use the existing Product/ProductCategory and Order editor models from utils/product.ts
and utils/order.ts for admin forms. They are deliberately different from public shop DTOs:
admins can edit prices and status and access customer addresses/private notes.
No separate category-detail, stock-mutation or status-change HTTP endpoint exists.
Status buttons save through the existing order PUT endpoint.

Errors: 404 for missing/non-admin access, 422 with field-path errors for validation,
409 for product/order stale edits and business conflicts. Do not assume all persistence
errors currently have a uniform envelope. Preserve and display loaded revisions in forms.

## Consuming project wiring

Extend database, auth and admin_workspace; optionally imagekit. Install the Tiptap v3
peers described in [README.md](README.md). Configure dbLoginPrefix and public.products
store settings. Import products components explicitly using #products or relative paths.
The layer already registers the Products and Orders sidebar sections under Shop.
Use relative same-origin API URLs on the admin domain and freshProductsData for useFetch.
Keep admin responses and SSR payloads out of shared caches.

The admin host also needs the consuming app's login/session routes, shared assets and
optional upload route. Inventory those layers separately: this is a products inventory,
not a complete application route allowlist. Upload currently uses POST
`/api/imagekit/upload`, outside the admin prefix. Block it on the public host when used
only for administration. Its own authorization still needs verification. A future
admin-prefixed upload adapter must not leave an unrestricted legacy endpoint behind.

## Caddy deployment example

See [Caddyfile.admin-boundary](examples/Caddyfile.admin-boundary). It uses a public
site with admin-path rejection and a separate loopback-only listener for cloudflared.
Replace sample domains/ports. The admin Nuxt process and public Nuxt process should
bind privately; no alternate public origin may bypass these rules. Configure the tunnel's
admin hostname to the private listener and protect the whole hostname with Access.
Retain Nuxt session/role checks; proxy access does not grant application permissions.

Caddy path matching is exact by default, so list both the bare prefix and its descendants.
Use handle, not handle_path: the latter strips the prefix that Nuxt needs.
Sources: [Caddy matchers](https://caddyserver.com/docs/caddyfile/matchers) and
[handle directive](https://caddyserver.com/docs/caddyfile/directives/handle).

The public fallback is suitable only after auditing the consuming app's remaining routes.
It is not a public-API allowlist. Prefer a public build that excludes admin routes as well
as the proxy block. Inherited APIs such as the separate `/api/orders` layer are not covered
by `/api/admin/*` and must be classified explicitly before exposing the project.

## Before first deployment

- Verify public requests to bare prefixes, descendants, trailing slashes and all HTTP
  methods get proxy 404s; probe encoded separators/dot segments and alternate origins too.
- Verify admin login and assets work through Access, and a non-admin application session
  still cannot access these APIs after passing Access.
- Add the missing client-revision checks to category PUT and DELETE operations: current
  category PUT and all three DELETE handlers use freshly loaded server revisions, so
  a stale browser can change/delete a record it did not last observe.
- Add bounded pagination/body limits and write-origin/CSRF protections; verify these in
  the consuming app, not just the layer. Audit logs should identify the acting admin.
- Category deletion spans bulk edits; order saves span stock and order documents. Verify
  partial-write recovery and concurrency before treating either as atomic.

The example is a deployment template, not an installed proxy configuration.

## Planned independent payments and courses

The [revised design](superpowers/specs/2026-11-14-products-payments-design.md) places generic
payment inspection/recovery under `/api/admin/payments`, order payment actions under
`/api/admin/products`, and future course administration under `/admin/courses` and
`/api/admin/courses`. All remain covered by the existing `/admin` and `/api/admin` proxy boundary.
The public callback belongs to payments: `/api/payments/v1/webhooks/netopia`.
These routes are proposed additions, not part of the current 14-operation inventory.
