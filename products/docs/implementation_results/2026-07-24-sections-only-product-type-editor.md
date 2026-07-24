# Sections-only Product Type editor

**Completed:** 2026-07-24  
**Branch:** `products-layer`

## Result

Product Types now own a direct `form.sections[].fields[]` hierarchy. Visual
form categories have been removed from the active data contract, builder,
runtime product editor, validation, CouchDB views, legacy migration, tests, and
current documentation.

The admin workflow is split into three focused routes:

- `/admin/products/types` — saved list and read-only overview;
- `/admin/products/types/new` — full-width creation workspace;
- `/admin/products/types/:id/edit` — full-width saved-type workspace.

Selecting a saved type never creates an editable clone. New and edit pages own
isolated working copies, page-level save/cancel actions, revision-aware
persistence, and existing deletion/commerce-mode protection.

## Implemented behavior

- Replaced `ProductTypeForm.categories` with `ProductTypeForm.sections`.
- Removed `ProductTypeFormCategory` and `ProductFormCategory.vue`.
- Simplified the builder to add, edit, reorder, and remove direct sections.
- Preserved all nine embedded core field types, label-to-key behavior,
  Product/SKU scope, flags, help text, width, string options, reordering,
  removal, and cross-section movement.
- Updated Product and SKU runtime editors, validation, public mapping, and
  contract recognition to flatten direct sections.
- Updated CouchDB Product Type views and legacy orders migration output to
  recognize or create only sections-shaped Product Types.
- Added a browse-only overview component with section and field summaries.
- Added protected dedicated new/edit pages that use the full admin content
  width and remain responsive on mobile.
- Updated current setup, adoption, and layer-agent guidance while preserving
  historical records.

## Regression findings

Authenticated QA exposed two issues that focused component tests did not
initially cover:

1. `types.vue` plus `types/new.vue` produced nested Nuxt routes, so the parent
   overview rendered at `/types/new`. Moving the overview to
   `types/index.vue` makes overview, new, and edit sibling routes.
2. `ProductFormSection` emits movement payloads as tuples. The simplified
   builder initially forwarded each tuple as one argument. Explicit tuple
   unpacking now preserves both field reordering and cross-section movement.

Both issues have regression coverage in the route-contract and full builder
component tests.

## Clean-break QA note

The local consumer contains an unsupported hidden old-shape Product Type with
the deterministic `product-type-1` document ID. Attempting to save a new
default draft correctly produced a CouchDB conflict rather than overwriting
that old document. No unsupported consumer data was modified or removed.

This confirms the documented clean-break requirement: consuming applications
must reset or recreate old Products-layer data before authoring current-shape
Product Types. A uniquely named temporary current-shape QA type was created
through the canonical admin API, used to verify the edit route, and deleted
afterward.

## Verification

- `bunx vitest --config vitest.config.ts products/tests orders/tests`
  - 36 test files passed;
  - 166 tests passed;
  - includes the composed Nuxt consumer production build.
- `git diff --check` passed for Products changes.
- Active Products source has no `ProductTypeFormCategory`,
  `form.categories`, visual-category controls, or visual-category runtime
  copy.
- Authenticated browser QA used `radu / sirius` against the `with-ui-2`
  consumer.
- Desktop `1440×1000`:
  - new route rendered the dedicated editor;
  - editor width matched the full Products content width;
  - all nine field types were added;
  - dynamic/manual keys and string select options worked;
  - field reorder, cross-section movement, removal, and forced SKU scope
    worked;
  - the saved overview reported two sections and one field;
  - the edit route opened without the saved-type rail.
- Mobile `390×844`:
  - identity controls stacked;
  - flags, section controls, field controls, and page actions remained usable;
  - document `scrollWidth` equaled `clientWidth` at `390px`;
  - normal vertical scrolling reached the complete editor.
- The temporary QA type was deleted and the saved list returned to
  `No saved types yet`.

Screenshots:

- `/Users/radu/.dev-browser/tmp/products-sections-only-editor-desktop.png`
- `/Users/radu/.dev-browser/tmp/products-sections-only-editor-mobile.png`

## Commits

- `2309e3a` — flatten Product Type forms to direct sections;
- `e3624f6` — update runtime and migration consumers;
- `cc53c30` — add browse-only overview and dedicated editor pages;
- `245a673` — update current sections-only authoring guidance;
- `a35edae` — fix sibling route registration and builder movement events;
- `b0d5b53` — cover dedicated route boundaries in the full suite.

