# Layer: products

Runtime: Nuxt 4, Vue 3.5, TypeScript. Admin-only product catalog and orders modelled on
WooCommerce (no public API or storefront yet). Guide: `docs/README.md`. Why: `docs/2026-11-10-woocommerce-design-critique.md`.

Consumed by: `apps/paleologu-prosti` (test app).

## Folder map

- `utils/product.ts` — the model (types, `normalizeProduct` / `normalizeCategory` checks,
  `missingVariations`, `slugify`, list summaries, category tree). Shared by pages and routes;
  no Nuxt imports, so it runs in Vitest as is.
- `utils/order.ts` — orders: types, `normalizeOrder`, `planStockChanges` (pure: how stock
  moves for a save), `withStockChange`, totals.
- `utils/design-documents.ts` — `_design/products` (slug and SKU lookups).
- `server/utils/products-db.ts` — database name, lazy init, admin guard, save helpers, unique
  slug, SKU conflicts. `server/utils/save-product.ts` — shared create/update path.
- `server/utils/products-orders.ts` — order storage and `saveOrderFromBody` (check, move stock
  with per-product retry, notes, undo the stock change if the order cannot be stored).
- `server/api/admin/products/**` — admin routes (see README), orders under `orders/`.
- `app/pages/admin/products/` — `index` (All products), `new`, `[id]`, `categories`,
  `orders/index`, `orders/new`, `orders/[number]`.
- `app/components/products/` — `ProductsAdminPage` (frame + shared `.pa-*` styles),
  `ProductsEditor`, `ProductsDataBox`, `ProductsVariations`, `ProductsRichText` (tiptap),
  `ProductsImageInput`, `ProductsTagsInput`, `ProductsOrderEditor`, `ProductsOrderItems`,
  `ProductsOrderStatus` (status header and the status buttons).
- `app/utils/products-admin.ts` — API error reading, image upload, date format,
  `freshProductsData` (useFetch `getCachedData`: fresh data on every navigation).

## Conventions

- Keep WooCommerce's words and layout in the admin (Product data, Regular price, Manage stock?,
  Used for variations, Move to Trash, …). New fields: use the WooCommerce name in camelCase and
  add it to the mapping table in the README.
- One CouchDB document per product (variations inside), per category and per order, in
  `${dbLoginPrefix}-products`. No extra document kinds without a strong reason.
- Every rule a save must satisfy lives in `normalizeProduct` / `normalizeCategory` (and is
  tested in `tests/product.spec.ts`); only checks that need the database (unique slug and SKU,
  parent exists) live in the routes. Errors are field-path → message maps (422).
- Admin APIs: `requireProductsAdmin` first (404 for anyone without the `admin` role). Saves send
  the loaded `_rev`; a stale one is a 409, never an overwrite.
- Server util exports are auto-imported by Nitro across layers: keep their names
  products-specific (`saveProductsDocument`, not `saveDocument`). Files that are not routes never
  go under `server/api/`.
- Styles: shared ones in `ProductsAdminPage.vue` under `.pa` with `--aw-*` tokens from
  admin_workspace; base input rules use `:where()` so component styles override them without
  `!important`. Nothing is added to the app's global CSS (the public site stays untouched).
- Import layer files explicitly (relative or `#products/...`); do not rely on component
  auto-registration.
- Stock moves only through orders' `planStockChanges` → `saveOrderFromBody`; an order line's
  `stockReduced` is the single record of what it holds. Order states that hold stock:
  `STOCK_HOLDING_STATUSES`. Never change these without updating `tests/order.spec.ts`.
- Order statuses change through the status buttons (`ORDER_TRANSITIONS`, `transitionLabel` in
  `utils/order.ts`; icons in `app/utils/products-admin.ts`), never a dropdown. One colour per
  status, `.pa-tone--<status>`, wherever a status shows. Icons use admin_workspace's `Icon`.
- Every `useFetch` in the admin pages uses `getCachedData: freshProductsData`, so a page never
  shows a product revision or stock level from an earlier visit.
- Sidebar: two admin_workspace sections, `products` and `products-orders`, both
  `group: "Shop"` and `fold: true` (one link each, pages as tabs). New admin pages go into one
  of them. "Add …" items carry `tab: "action"`. List pages pass `title-in-shell` to
  `ProductsAdminPage` (ledger hides their title row); the full-width ledger rule for `.pa` lives
  in admin_workspace's `ledger.css`, not here.
- Admin routes and pages stay under `/api/admin/products` and `/admin/products`, so the
  separate `orders` layer (`/admin/orders`, `/api/orders`) never clashes with them.
- Store settings live in `runtimeConfig.public.products` (flat keys, `NUXT_PUBLIC_PRODUCTS_*`).
  `orderInvoicePath` + `orderInvoiceApi` (optional) turn on the order screen's invoice button;
  the invoice documents themselves are built by `orderInvoiceDocument` in
  `server/utils/products-manual-invoice.ts` and stored by the app's invoice service.

## Dependencies

- Needs `database`, `auth` (page middleware `auth` + `role-auth`) and `admin_workspace`
  (layout and sidebar) in the consuming app. Optional `imagekit` for uploads.
- Peer: `@tiptap/vue-3`, `@tiptap/starter-kit` v3 from the consuming app.
- The `orders` layer does not use this layer (its own products and orders stay as they are).

## Tests

`bunx vitest run --config vitest.config.ts products/tests` from the layers repository
(`product.spec.ts`, `order.spec.ts`). Check
admin pages in a consumer (`apps/paleologu-prosti`, `bun run dev`, port 4127).

## History

The earlier schema-driven version (product types, SKU/inventory documents, reservations,
legacy migration, orders integration) is in this branch's history at commit `ff8fb97`.
