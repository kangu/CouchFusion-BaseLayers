# Final branch review fixes

Date: 2026-07-21

## Outcome

This pass closes the release-blocking catalog, inventory, form-authoring access,
and persistence findings found by the final `products-layer` review. It retains
the mutable product-form contract: there is no draft, publication, or schema
version lifecycle.

## Catalog and SKU decisions

- Simple SKU name and sellable status are editable in the canonical product
  editor. A new simple product starts with a non-empty SKU name and an active
  SKU; variant rows expose the same status control.
- Removing a persisted variant archives it revision-safely. The SKU and its
  inventory history remain available for reservation/audit safety, while
  archived SKUs are excluded from admin editing aggregates and public output.
- Every new simple or variant SKU receives an idempotent zero-stock inventory
  document. Saving an older SKU that lacks inventory backfills it. Stock must
  still be assigned explicitly before checkout can reserve it.
- Product, SKU, category, and inventory writes now merge the revision returned
  by CouchDB, allowing the returned document to be saved again without reload.
- Public `status + productTypeId` filtering uses a combined CouchDB view so the
  filter is applied before cursor pagination.
- Category slugs are globally unique because the public category endpoint
  resolves a single global slug rather than a hierarchical path.

## Partial bulk writes

The shared CouchDB helper still rejects `_bulk_docs` per-document failures, but
its error now carries the complete CouchDB result array. This cross-layer change
is necessary because HTTP success does not mean every document succeeded.
Existing callers preserve their previous throwing behavior. The catalog
persistence adapter alone consumes the structured results, merges successful
revisions, reports `CATALOG_PARTIAL_WRITE`, and allows a revision-safe retry to
create any missing SKU or inventory document without duplicating successful
documents.

## API and authorization

- Catalog validation and known conflict, not-found, in-use, category, and
  commerce-mode errors are translated to stable 4xx responses. Dynamic field
  issues are retained in the response payload.
- `product-forms-manager` is the canonical forms-only role. It can open the
  Fields and Form fragments workspace and read the product-type summaries those
  pages need, but it cannot mutate types or catalog entries.
- Product-type and category dependency checks fail closed when the
  authoritative CouchDB view cannot be read.
- Product type identity inputs, commerce mode, fragment toggles, and the form
  builder are locked while save or delete is in progress.

## Verification coverage

Regression coverage includes simple and variant editor status controls,
archival of omitted persisted SKUs, public/admin visibility, inventory
bootstrap, simple and variant stock reservation, consecutive revision-safe
saves, partial bulk success and retry, combined public filters, global category
slug uniqueness, stable route errors, forms-only authorization, fail-closed
references, and mutation locking.
