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
- Add tests before production behavior and run them with `bunx vitest --config vitest.config.ts products/tests/...` from the layers repository.

## Documentation

- Design: `docs/superpowers/specs/2026-07-19-products-layer-design.md`
- Implementation plan: `docs/superpowers/plans/2026-07-19-products-layer-implementation.md`
- Task results: `docs/implementation_results/`
