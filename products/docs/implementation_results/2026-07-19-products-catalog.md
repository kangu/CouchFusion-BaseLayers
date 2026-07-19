# Simple and variant product catalog

## Initial prompt

Support two product options: a product containing explicitly managed SKUs, as
in Indux, and a simple product that is effectively one automatically managed
SKU. Keep product editing available through the products layer's admin
integration.

## Implementation summary

- Added a pure aggregate builder for product and SKU CouchDB documents.
- Simple products create exactly one stable `default` SKU and do not expose
  independent SKU mutations.
- Variant products require explicit, unique SKU IDs and codes; at most one can
  be selected as default, with the first selected deterministically when none
  is marked.
- Added a guarded commerce-mode transition that blocks ambiguous
  variant-to-simple conversion unless exactly one SKU remains.
- Added revision-safe catalog persistence, published-schema loading, dynamic
  product/SKU validation, slug and SKU-code uniqueness checks, and bulk writes.
- Preserved unknown dynamic values so retired fields remain migration-safe.
- Added exact schema-version public mapping that removes revisions, private or
  retired fields, archived SKUs, and internal persistence metadata.
- Added cursor-based catalog pages and aggregate archiving.
- Added protected admin routes and canonical public routes. All handlers return
  `{ data, issues }` and delegate persistence and validation to the service.

## API contract

Public:

- `GET /api/products`
- `GET /api/products/:slug`

Admin (`products:catalog:view` or `products:catalog:edit`):

- `GET|POST /api/admin/products`
- `GET|PUT|DELETE /api/admin/products/:id`
- `POST /api/admin/products/:id/skus`
- `PUT /api/admin/products/:id/skus/:skuId`

The update endpoints require explicit expected revisions. `DELETE` archives the
product and its SKUs rather than removing historical documents.

## Verification

Command:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/commerce-documents.spec.ts \
  products/tests/catalog-service.spec.ts \
  products/tests/public-mapping.spec.ts \
  products/tests/catalog-routes.spec.ts
```

Result: 4 test files passed, 11 tests passed.
