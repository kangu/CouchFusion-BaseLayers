# Product Type overview facts layout

**Completed:** 2026-07-30  
**Branch:** `products-layer`

## Result

The Product Type overview’s right-column facts are readable again. Name, Slug,
and Commerce mode now render as full-width label/value rows instead of nested
columns that collapse values into one-character lines.

## Root cause

`ProductTypeOverview.vue` divided `.summary-facts` into three columns while the
shared Products stylesheet independently made each child a two-column
label/value row. Each value therefore received only a fraction of a narrow
third-column. `overflow-wrap: anywhere` then allowed the browser to break every
character.

## Implementation

- Removed the overview-specific three-column facts grid.
- Removed the redundant component child-grid rule.
- Delegated desktop fact geometry to the shared summary-row style.
- Changed value wrapping from `anywhere` to `break-word`.
- Added a shared mobile rule that stacks each label above its value.
- Kept the saved-type rail, metrics, selection, and editing behavior unchanged.

## Verification

- The Products visual-system regression test passed.
- Existing Product Type overview component tests passed.
- `bunx vitest --config vitest.config.ts products/tests orders/tests` completed
  with 36 test files and 174 tests passing.
- The composed Nuxt consumer production build completed inside that suite.
- `git diff --check` passed.
