# Legacy orders catalog migration

## Scope

Import each consuming app repository's flat `orders_product` catalog into its
`${dbLoginPrefix}-products` database without coupling the products layer to a
specific app repository.

## Implementation summary

- Added bounded `_all_docs` discovery so migration remains available after the
  orders layer removes its legacy product views, with a revision/count signature.
- Added dry-run jobs that write migration state but no catalog documents.
- Added one deterministic app-specific simple product type with its embedded
  resolved contract, a reusable legacy fragment, and five typed legacy field definitions.
- Mapped every legacy product to a product, hidden default SKU, and inventory
  document while preserving legacy ID and slug aliases.
- Preserved active/draft/archived state, dynamic values, timestamps, price,
  currency, and stock.
- Added deterministic duplicate-slug suffixing and unique legacy SKU codes.
- Added bounded batch checkpoints that carry each returned CouchDB revision,
  idempotent document creation, failure state, and resumable retry.
- Added persisted target read-back for product/SKU/inventory presence and real
  stock parity instead of inferring success from the source input.
- Blocked execution when the source signature changed after dry run.
- Added capability-protected discover, dry-run, execute, status, and retry APIs
  plus working admin workspace controls.

## Verification

```bash
bunx vitest --config vitest.config.ts \
  products/tests/legacy-migration.spec.ts \
  products/tests/migration-routes.spec.ts
```

Result: 2 test files passed, 5 tests passed. Coverage includes form-contract and
aggregate creation, stock parity, duplicate slugs, archived records,
idempotency, changed-source rejection, partial failure, and resume.
