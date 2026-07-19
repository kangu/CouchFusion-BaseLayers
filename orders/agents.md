# Layer: orders

`Runtime: nuxt 4.x, vue 3.5.x`

Orders layer: purchase persistence, cash-on-delivery checkout, compatibility product APIs, and admin label settings. Product schemas, catalog data, SKUs, and inventory are owned by the `products` layer. Orders remain backed by a per-app CouchDB database (`<dbLoginPrefix>-orders`). Consuming applications live in independent repositories and adopt layer releases independently.

## Folder map
- `app/pages/admin/orders/products.vue` — compatibility redirect from the former editor to `/admin/products`.
- `server/plugins/init.ts` — DB init: validates env, resolves db name from `dbLoginPrefix`, installs `ordersDesignDocument`.
- `server/api/orders/` — admin endpoints:
  - `GET /api/orders` (list purchases)
  - `POST /api/orders/cash-on-delivery` (public checkout using products-layer inventory reservations)
  - `GET/POST /api/orders/products`, `PUT/DELETE /api/orders/products/:id` (deprecated adapters)
  - `GET/PUT /api/orders/settings/admin-labels`
- `server/api/store/products/` — public storefront: `GET /api/store/products`, `GET /api/store/products/:slug`.
- `server/utils/products-client.ts` — typed boundary to the products catalog and inventory services; preserves legacy HTTP shapes.
- `server/utils/` — `orders-database.ts` (orders DB name resolution), `catalog.ts` (legacy adapter types + purchase snapshot builder), `auth.ts`, `admin-labels.ts`.
- `utils/design-documents.ts` — CouchDB design doc (`_design/orders`) containing purchase-only views.
- `tests/` — `admin-labels.spec.ts`, `catalog.spec.ts`.
- `docs/` — `README.md` + `implementation_results/` (cash-on-delivery, admin labels, state analysis).

## Public API / Exports
- Alias: none declared in `nuxt.config.ts`. Import via relative `#database`-style paths or explicit relative imports.
- Admin product navigation and editing are provided by the extended `products` layer at `/admin/products`.
- HTTP endpoints listed in Folder map above.
- Server utils (explicit relative imports):
  - `resolveOrdersDatabaseName(dbLoginPrefix)`, `getOrdersDatabaseName()` (`server/utils/orders-database.ts`)
  - `getOrdersProductsClient()` (`server/utils/products-client.ts`)
  - `buildCashOnDeliveryPurchase(...)`, `OrdersProductDocument` type (`server/utils/catalog.ts`)
  - admin-label getters/setters (`server/utils/admin-labels.ts`)

## Conventions
- DB name pattern: `${dbLoginPrefix}-orders` — never hardcode; use `resolveOrdersDatabaseName`.
- The orders database owns `purchase` documents only. `orders_product` exists solely as an in-memory compatibility response shape.
- `dbLoginPrefix` is read from `runtimeConfig.dbLoginPrefix` (set by consuming app).
- Public store endpoints (`/api/store/**`) must NOT require auth; admin endpoints (`/api/orders/**` except cash-on-delivery) require `admin` role via `server/utils/auth.ts`.
- Set `runtimeConfig.orders.productsTypeId` to the published simple product type used by legacy write adapters. Canonical `/api/admin/products` writes do not depend on this compatibility setting.

## Dependencies
- Peer: no `package.json` present — inherits from consuming app (Nuxt 4).
- Extends layer: `../products` (which extends `../database`). Uses `#products` catalog and inventory services plus `#database/utils/couchdb` for purchase persistence.
- Runtime deps expected from consuming app: `h3` (via Nuxt/Nitro), `node:crypto`.
- Consuming app must provide `runtimeConfig.dbLoginPrefix` and an `auth`/`role-auth` middleware + `admin-workspace` layout.

## Build / Test commands
No `package.json` and no standalone lint/typecheck script. Colocated specs:

```bash
# from repo root
npx vitest run layers/orders
```

Typecheck/lint inside a consuming app:

```bash
cd apps/bitvocation && nuxt typecheck   # or any other consumer
```

## Gotchas / Pitfalls
- No `package.json` exists in this layer — version/peer info is implicit. Add one if standalone tooling is needed.
- Cash-on-delivery reserves products-layer inventory before persisting the purchase snapshot. A failed purchase write releases the reservation; committed purchases consume reserved stock.
- Retry-safe checkout callers send a stable `Idempotency-Key`; orders persist the key and reservation ID so interrupted commits can resume without a second order or stock deduction.
- `getOrdersDatabaseName()` calls `useRuntimeConfig()` — must run inside Nitro request context, not at module load.
- Admin-label settings remain stored in the orders CouchDB database.
- Public `/api/store/products/:slug` does no role check — ensure no sensitive fields leak into the product doc shape.

## Cross-references
- Root: `/Users/radu/Projects/nuxt-apps/AGENTS.md`
- Layer docs: `docs/README.md`, `docs/implementation_results/`.
- Related layers: `layers/database`, `layers/admin_workspace`, `layers/ui_navigation`, `layers/auth`.
- Related skills: none specific.
