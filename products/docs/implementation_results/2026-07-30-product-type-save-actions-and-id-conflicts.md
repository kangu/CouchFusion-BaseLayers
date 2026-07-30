# Product Type save actions and ID conflicts

**Completed:** 2026-07-30  
**Branch:** `products-layer`

## Result

Long Product Type forms now expose **Save type** actions in both the page
header and a normal-flow action row below the editor. New and saved editors use
the same copy, pending state, and page-owned persistence functions. The bottom
row is responsive but not sticky.

New Product Types now receive opaque immutable IDs from
`crypto.randomUUID()`. The visible saved-type sequence remains responsible only
for the initial human-readable name and slug. Sequence selection checks saved
slugs rather than opaque IDs, preventing repeated `product-type-1` defaults.

## Conflict handling

The reported failure was caused by an unsupported old-shape document owning
`product_type:product-type-1`. Because unsupported documents are hidden from
current Product Type listings, the old sequence-based draft reused that ID and
CouchDB rejected the create.

The Product Type admin service now treats every occupied exact ID as reserved:

- supported documents retain revision-aware update behavior;
- unsupported documents produce `PRODUCT_TYPE_ID_CONFLICT`;
- the existing document is never overwritten.

Product Type POST, PUT, and DELETE routes now use the shared catalog error
normalizer. ID, revision, slug, usage, and commerce-mode conflicts return HTTP
409 instead of escaping as generic HTTP 500 responses.

## Verification

- Focused draft utility, page, workbench, store, and editor tests passed.
- The unsupported-ID service regression test passed without modifying the old
  document.
- Product Type conflict normalization and mutation route boundary tests passed.
- New/edit page contracts confirm two Save type action locations and no
  remaining Add type copy.
- `bunx vitest --config vitest.config.ts products/tests orders/tests` completed
  with 36 test files and 173 tests passing.
- The composed Nuxt consumer production build completed inside that suite.
- `git diff --check` passed, and active new/edit page source contains no
  remaining Add type or Adding… copy.
