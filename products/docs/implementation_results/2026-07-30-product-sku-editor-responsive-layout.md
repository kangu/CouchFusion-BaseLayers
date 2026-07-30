# Product SKU editor responsive layout

**Completed:** 2026-07-30  
**Branch:** `products-layer`

## Result

Simple and variant SKU controls no longer collapse into narrow
character-wrapped columns when the Product editor reserves space for its right
rail.

## Root cause

Both SKU editors used fixed fractional grids. The simple editor assigned five
tracks down to `0.55fr`; the variant editor combined five fractional controls
with fixed index/remove tracks. Their viewport media queries could not detect
when the editor’s actual main column was already too narrow.

## Implementation

- Replaced the simple SKU grid with auto-fit tracks that keep every control at
  least 9rem wide whenever possible.
- Grouped variant Name, Code, Price, Currency, and Status controls in the same
  auto-fit grid.
- Moved variant index and Remove into a separate row header.
- Kept dynamic fields and inventory full width.
- Restored normal wrapping for SKU labels.
- Preserved single-column dynamic fields and stacked actions on mobile.
- Left all SKU data, events, validation, and persistence unchanged.

## Verification

- Responsive visual-system regression tests passed.
- Simple and variant Product editor component tests passed.
- `bunx vitest --config vitest.config.ts products/tests orders/tests` completed
  with 36 test files and 175 tests passing.
- The composed Nuxt consumer production build completed inside that suite.
- `git diff --check` passed.
