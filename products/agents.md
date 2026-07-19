# Layer: products

Runtime: Nuxt 3/4, Vue 3, TypeScript.

The products layer owns schema-driven product and SKU catalogs, storefront categories, basic inventory reservations, admin editing, migration from legacy `orders_product` documents, and canonical product APIs.

## Core conventions

- Use the `#products` alias for cross-layer imports.
- Store data in `${dbLoginPrefix}-products`.
- Extend `database`; consuming apps also provide `auth` and `admin_workspace` for protected admin pages.
- Keep form categories separate from storefront categories.
- Simple products always persist one default SKU; variant products persist explicit SKUs.
- Keep stable commerce fields outside dynamic `values` maps.
- Never delete unknown dynamic values implicitly.
- Published schema versions are immutable resolved snapshots.
- Compose this layer with `auth` and `admin_workspace` to activate the protected
  `/admin/products/**` pages and role-aware sidebar section.
- Configure additional trusted renderer IDs in
  `runtimeConfig.products.rendererIds`; register their Vue components through
  `registerProductRenderer` on the client.
- Add tests before production behavior and run them with `bunx vitest --config vitest.config.ts products/tests/...` from the layers repository.

## Documentation

- Design: `docs/superpowers/specs/2026-07-19-products-layer-design.md`
- Implementation plan: `docs/superpowers/plans/2026-07-19-products-layer-implementation.md`
- Task results: `docs/implementation_results/`

## Admin workspace surface

- Catalog: `/admin/products`
- Product types and form builder: `/admin/products/types`
- Reusable form fragments: `/admin/products/fragments`
- Typed field definitions: `/admin/products/fields`
- Storefront categories: `/admin/products/categories`
- Legacy migration: `/admin/products/migrations`

The default page middleware requires `admin`, while all writes remain protected
by server-side products capabilities.
