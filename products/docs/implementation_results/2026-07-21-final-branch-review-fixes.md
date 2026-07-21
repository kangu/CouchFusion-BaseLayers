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
  document. Saving an older SKU that lacks inventory backfills it. The admin
  aggregate loads current inventory for every visible SKU; the simple and
  variant editors show available/reserved stock and save availability through
  the existing revision-aware inventory endpoint. Stock must still be assigned
  explicitly before checkout can reserve it.
- Newly added variants use collision-resistant IDs so removing and adding a row
  cannot accidentally revive an archived SKU identity.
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
persistence adapter alone consumes the structured results. Product aggregate,
standalone SKU, and archive writes merge successful revisions and retry only
failed/missing documents inside the same service call, with a three-attempt
bound. A re-read treats an identical document as already successful, retries an
unchanged revision, and returns a stable conflict/recovery response if another
writer changed the target. A failed pre-write inventory lookup also releases a
new type claim when no product was created.

## API and authorization

- Catalog validation and known conflict, not-found, in-use, category, and
  commerce-mode errors are translated to stable 4xx responses. Dynamic field
  issues are retained in the response payload. Stable commerce structure
  errors, including duplicate variant IDs/codes, are field-addressable issues.
- `product-forms-manager` is the canonical forms-only role. It can open the
  Fields and Form fragments workspace and read the product-type summaries those
  pages need, but it cannot mutate types or catalog entries. Its role names are
  deliberately non-configurable so server, page, and navigation checks remain
  aligned; other capability role maps remain configurable.
- The stock controls embedded in the canonical product editor remain
  administrator-only. `products:inventory:edit` is documented as a server API
  capability for custom stock surfaces; a non-admin stock manager also needs
  `products:catalog:view` plus consumer-owned page and navigation authorization.
- Product-type and category dependency checks fail closed when the
  authoritative CouchDB view cannot be read.
- Product type identity inputs, commerce mode, fragment toggles, and the form
  builder are locked while save or delete is in progress.

## Verification coverage

Regression coverage includes simple and variant editor status controls,
archival of omitted persisted SKUs, public/admin visibility, inventory
bootstrap, simple and variant stock reservation, consecutive revision-safe
saves, same-call partial bulk recovery for aggregate/SKU/archive writes, claim
rollback, combined public filters, global category slug uniqueness, stable
route errors, forms-only authorization, fail-closed references, and mutation
locking.
