# Hierarchical storefront categories

## Scope

Add persisted storefront navigation categories without conflating them with the
visual categories and sections used by the product form builder.

## Implementation summary

- Added a pure tree builder with deterministic recursive ordering.
- Added parent validation for self-links, missing parents, and descendant
  cycles.
- Added CouchDB-backed category CRUD with deterministic document IDs,
  optimistic revisions, and sibling-local normalized slug uniqueness.
- Blocked deletion when a category has children or is assigned to products.
- Added public tree output that removes hidden categories and their subtrees.
- Added canonical public category routes and capability-protected management
  routes, all returning `{ data, issues }`.

## API contract

Public:

- `GET /api/products/categories`
- `GET /api/products/categories/:slug`

Admin:

- `GET|POST /api/admin/products/categories`
- `PUT|DELETE /api/admin/products/categories/:id`

Reads require `products:catalog:view`; mutations require
`products:categories:manage`.

## Verification

```bash
bunx vitest --config vitest.config.ts \
  products/tests/category-tree.spec.ts \
  products/tests/category-service.spec.ts \
  products/tests/category-routes.spec.ts
```

Result: 3 test files passed, 6 tests passed.
