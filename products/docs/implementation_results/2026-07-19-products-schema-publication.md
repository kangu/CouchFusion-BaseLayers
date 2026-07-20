# Products schema resolution and publication

> Superseded on 2026-07-20 by the mutable product-type workflow documented in
> `2026-07-20-mutable-product-types.md`. The publication routes, capabilities,
> service, version documents, and admin controls described below were removed.
> This file remains as a historical implementation record.

## Initial prompt

Embed the Indux-style product type and field system fully in the new products
layer, including reusable form fragments, visual categories and sections, and
editing through the admin workspace integration.

## Implementation summary

- Added deterministic product-type resolution across ordered reusable fragments
  and type-local form layouts.
- Enforced unique category, section, placement, and field-use constraints and
  validated field scope, status, and renderer availability.
- Added immutable schema-version publication with optimistic revision checks;
  the snapshot is written before the product type's published-version pointer.
- Added configurable server-side capabilities with secure admin-only defaults
  and uniform not-found responses for unauthorized requests.
- Added CouchDB-backed CRUD for field definitions, form fragments, and product
  types, with deterministic document IDs and preserved creation metadata.
- Added protected admin schema routes for listing, saving, updating, and
  publishing. All handlers delegate to services and return `{ data, issues }`.
- Added `runtimeConfig.products.roleMap` so consuming repositories can configure
  roles without changing the layer.

## Admin API contract

- `GET|POST /api/admin/products/schema/fields`
- `GET|POST /api/admin/products/schema/fragments`
- `GET|POST /api/admin/products/schema/types`
- `PUT /api/admin/products/schema/types/:id`
- `POST /api/admin/products/schema/types/:id/publish`

Draft editing requires `products:schema:edit`. Publication requires the
separate `products:schema:publish` capability and records the authenticated
CouchDB username in the immutable version document.

## Verification

Command:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/database.spec.ts \
  products/tests/value-validation.spec.ts \
  products/tests/renderer-registry.spec.ts \
  products/tests/schema-resolution.spec.ts \
  products/tests/capabilities.spec.ts \
  products/tests/schema-publication.spec.ts \
  products/tests/schema-admin-service.spec.ts
```

Result: 7 test files passed, 19 tests passed.

The repository-wide baseline still contains previously recorded unrelated
failures; targeted products and orders suites remain the implementation gate.
