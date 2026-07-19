# Products editing in admin workspace

## Scope

Embed complete product, SKU, schema, form-builder, field, fragment, category,
and migration editing in the products layer while integrating navigation and
layout through `admin_workspace`.

## Implementation summary

- Registered a role-aware Products sidebar section through merged
  `appConfig.adminWorkspace.sections`.
- Applied the configured admin workspace layout only to `/admin/products/**`
  routes and added auth/role middleware metadata to every page.
- Added separate Pinia stores for catalog state and schema-builder state.
- Added a dynamic product editor that renders published field definitions and
  branches cleanly between an inline managed SKU and explicit variant SKUs.
- Added a visual form builder with category → section → placement structure,
  reusable fragment insertion, global duplicate prevention, immutable draft
  updates, field widths, and publication read-only mode.
- Added catalog, new/edit product, product type, fragment, field, storefront
  category, and migration admin pages.
- Added an exact schema-version endpoint so existing products always edit
  against their persisted immutable schema contract.
- Split pure renderer IDs from client Vue component registration, preventing
  client SFCs from leaking into Nitro while supporting trusted consuming-app
  IDs through `runtimeConfig.products.rendererIds`.

## Visual direction

The frontend-design workflow produced a restrained catalog-studio language:
warm paper surfaces, dark editorial typography, orange proofing marks, compact
data-led controls, and responsive workbench layouts. It stays compatible with
the existing admin shell while making schema composition visually distinct.

## Verification

Component and integration tests:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/admin-navigation.spec.ts \
  products/tests/product-editor.spec.ts \
  products/tests/form-builder.spec.ts \
  products/tests/server-boundaries.spec.ts
```

Isolated consuming-app build:

```bash
COUCHDB_ADMIN_AUTH=YWRtaW46YWRtaW4= \
COUCHDB_COOKIE_SECRET=products-fixture-secret \
bunx nuxt build
```

Run from `products/tests/fixtures/consumer`. Result: Nuxt 4 client, SSR, and
Nitro builds completed successfully. The auth layer emitted one existing
ineffective-dynamic-import warning; it did not affect the build.

The fixture declares the peer dependencies required by `auth`, `database`, and
`admin_workspace` and does not modify any consuming app repository.
