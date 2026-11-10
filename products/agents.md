# Layer: products

Runtime: Nuxt 4, Vue 3.5, TypeScript. Admin-only product catalog modelled on WooCommerce
(no public API or storefront yet). Guide: `docs/README.md`. Why: `docs/2026-11-10-woocommerce-design-critique.md`.

Consumed by: `apps/paleologu-prosti` (test app).

## Folder map

- `utils/product.ts` — the model (types, `normalizeProduct` / `normalizeCategory` checks,
  `missingVariations`, `slugify`, list summaries, category tree). Shared by pages and routes;
  no Nuxt imports, so it runs in Vitest as is.
- `utils/design-documents.ts` — `_design/products` (slug and SKU lookups).
- `server/utils/products-db.ts` — database name, lazy init, admin guard, save helpers, unique
  slug, SKU conflicts. `server/utils/save-product.ts` — shared create/update path.
- `server/api/admin/products/**` — admin routes (see README).
- `app/pages/admin/products/` — `index` (All products), `new`, `[id]`, `categories`.
- `app/components/products/` — `ProductsAdminPage` (frame + shared `.pa-*` styles),
  `ProductsEditor`, `ProductsDataBox`, `ProductsVariations`, `ProductsRichText` (tiptap),
  `ProductsImageInput`, `ProductsTagsInput`.
- `app/utils/products-admin.ts` — API error reading, image upload, date format.

## Conventions

- Keep WooCommerce's words and layout in the admin (Product data, Regular price, Manage stock?,
  Used for variations, Move to Trash, …). New fields: use the WooCommerce name in camelCase and
  add it to the mapping table in the README.
- One CouchDB document per product (variations inside) and per category, in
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
- Store settings live in `runtimeConfig.public.products` (flat keys, `NUXT_PUBLIC_PRODUCTS_*`).

## Dependencies

- Needs `database`, `auth` (page middleware `auth` + `role-auth`) and `admin_workspace`
  (layout and sidebar) in the consuming app. Optional `imagekit` for uploads.
- Peer: `@tiptap/vue-3`, `@tiptap/starter-kit` v3 from the consuming app.
- The `orders` layer does not use this layer (its own products stay as they are).

## Tests

`bunx vitest run --config vitest.config.ts products/tests` from the layers repository. Check
admin pages in a consumer (`apps/paleologu-prosti`, `bun run dev`, port 4127).

## History

The earlier schema-driven version (product types, SKU/inventory documents, reservations,
legacy migration, orders integration) is in this branch's history at commit `ff8fb97`.
