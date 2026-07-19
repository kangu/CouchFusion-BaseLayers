# Products persistence foundation

## Initial prompt

Create a new reusable `products` layer based on the Indux schema-driven product model, with product form categories and sections, simple and variant products, admin workspace integration, migration, and orders compatibility.

## Plan

1. Establish the Nuxt layer package and `#products` alias.
2. Define typed product, SKU, category, inventory, reservation, migration, field, fragment, product-type, and schema-version contracts.
3. Resolve the per-app `${dbLoginPrefix}-products` database name.
4. Install the `_design/products` query views during Nitro initialization.
5. Add the products alias to the shared layer Vitest configuration.
6. Verify the foundation through a red-green TDD cycle.

## Implementation summary

- Added the `@my/products` Nuxt 3/4 layer package extending `database`.
- Added the `#products` alias and strict TypeScript configuration.
- Added focused document contracts without catch-all properties.
- Added database-name resolution with a configuration error for missing prefixes.
- Added product, SKU, category, schema, migration, and reservation CouchDB views.
- Added startup database/design-document initialization.
- Added layer-local working instructions and documentation pointers.
- Added the shared Vitest resolver aliases for `#products`.

## Verification

Command:

```bash
bunx vitest --config vitest.config.ts products/tests/database.spec.ts
```

Result: 1 test file passed, 3 tests passed.

The repository-wide baseline still contains the unrelated failures approved before implementation; targeted products and orders suites remain the execution gate.
