# Layer: products

Runtime: Nuxt 3/4, Vue 3, TypeScript.

The products layer owns type-driven product and SKU catalogs, storefront categories, basic inventory reservations, admin editing, migration from legacy `orders_product` documents, and canonical product APIs.

## Core conventions

- Use the `#products` alias for cross-layer imports.
- Store data in `${dbLoginPrefix}-products`.
- Extend `database`; consuming apps also provide `auth` and `admin_workspace` for protected admin pages.
- Keep embedded Product Type sections separate from storefront categories.
- Simple products always persist one default SKU; variant products persist explicit SKUs.
- Keep stable commerce fields outside dynamic `values` maps.
- Never delete unknown dynamic values implicitly.
- Saved product types are immediately usable. A save overwrites the current
  embedded form revision-safely; there is no draft/publish/version lifecycle.
- Product types directly own sections and embedded fields. Sections contain
  only their title and ordered fields; they do not carry guidance descriptions.
- Adding a field creates a Text field directly; administrators choose another
  core type from the field card when needed.
- New Product Types use opaque immutable IDs. Both new and saved type editors
  expose matching Save type actions at the top and bottom of the form.
- Any occupied Product Type document ID is reserved, including unsupported
  old-shape documents; mutation routes normalize these conflicts to HTTP 409.
- Only the nine bundled core field types are supported; renderer metadata is
  derived and consumer renderer registration is not available.
- Compose this layer with `auth` and `admin_workspace` to activate the protected
  `/admin/products/**` pages and role-aware sidebar section.
- Add tests before production behavior and run them with `bunx vitest --config vitest.config.ts products/tests/...` from the layers repository.
- Consumers are separate Git repositories. Adopt and verify one consumer at a time; never batch-write across repositories.
- If `orders` is consumed, it already extends this layer. Configure `runtimeConfig.orders.productsTypeId` only while legacy write adapters remain in use.
- Application environment values stored in CouchDB `_config` use flat entries in `cf_env_<app-slug>`; products does not introduce nested `_config` values.

## Documentation

- Design: `docs/superpowers/specs/2026-07-19-products-layer-design.md`
- Implementation plan: `docs/superpowers/plans/2026-07-19-products-layer-implementation.md`
- Task results: `docs/implementation_results/`
- Setup/API guide: `docs/README.md`
- New-app getting started guide: `docs/getting-started-new-app.md`
- Per-repository rollout: `docs/consumer-adoption-checklist.md`

## Admin workspace surface

- Catalog: `/admin/products`
- Product type overview: `/admin/products/types`
- New Product Type editor: `/admin/products/types/new`
- Saved Product Type editor: `/admin/products/types/:id/edit`
- Storefront categories: `/admin/products/categories`
- Legacy migration: `/admin/products/migrations`

Catalog, type, category, inventory, and migration pages require `admin` by
default, while all writes remain protected by server-side Products
capabilities.

The inventory controls embedded in the canonical product editor remain
administrator-only. `products:inventory:edit` is a server API capability for
that page or for a consumer-provided stock surface. A non-admin stock role also
needs `products:catalog:view` to load product/SKU aggregates; do not infer page
or navigation access from the inventory capability.

## Compatibility and release verification

- Canonical public APIs are `/api/products/**`; canonical editing APIs are `/api/admin/products/**`.
- `/api/store/products/**` and `/api/orders/products/**` belong to the orders compatibility boundary and must carry deprecation metadata/headers.
- Product type deletion is blocked while products reference the type, and a
  populated type cannot change commerce mode without an explicit migration.
- The embedded Product Type model is a clean break. Consuming apps reset or
  recreate old Products-layer Product Type, Product, and SKU data.
- Migration is dry-run gated, source-signature protected, deterministic, checkpointed, and restartable.
- Before completion run the products+orders Vitest suites and build `tests/fixtures/consumer` with the auth layer's required fixture environment values.
