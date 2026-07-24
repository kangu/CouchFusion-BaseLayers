# Embedded Product Type Fields

**Completed:** 2026-07-24
**Branch:** `products-layer`

## Result

Products form authoring now lives entirely inside Product Types. A type owns
visual categories, sections, and embedded fields based on the nine bundled
core types. Standalone Fields, Form Fragments, custom renderer registration,
and schema lifecycle concepts are absent from the active Products feature.

The Product Types admin page remains browse-first. Selecting a saved type shows
its overview; editing is explicit and uses an isolated working copy. New and
edited types persist only through **Add type** or **Save type**, while
**Cancel editing** discards the complete local copy.

## Implemented behavior

- Added the embedded `ProductTypeDocument.form` model and validation helpers.
- Added direct category, section, and inline field composition.
- Added label-to-key synchronization until the key is manually customized.
- Added Product/SKU scope, Required/Public/Visible controls, help text, width,
  and string-valued Select/Multi-select options.
- Added field reordering, cross-section movement, and category/section/field
  removal.
- Derived runtime renderer, value type, and cardinality from the core type.
- Updated product validation, Product/SKU editors, and public mapping to
  consume embedded fields while preserving unknown values.
- Reduced Products navigation to Catalog, Product types, Categories, and
  Migrations.
- Removed form-only permissions, renderer configuration, obsolete routes,
  pages, stores, components, utilities, and tests.
- Updated legacy orders migration to create one embedded Product Type without
  standalone form documents.
- Updated current setup and consumer-adoption documentation for the clean
  break.

## Clean-break contract

Existing standalone form documents and old-shape Product Types are ignored and
not converted. Existing Products-layer Product and SKU data is not converted
either. Consumers must reset or recreate Products data when adopting this
model. The legacy orders source migration remains available and creates only
current-shape catalog documents.

## Verification

- `bunx vitest --config vitest.config.ts products/tests orders/tests`
  - 35 files passed
  - 163 tests passed
  - includes the composed Nuxt consumer production build
- Active-source/current-documentation boundary scan found no removed routes,
  permissions, roles, or legacy form-contract properties.
- `git diff --check` passed.
- Authenticated local QA used `radu / sirius` against the `with-ui-2`
  consumer.
- Desktop QA at `1440×1000` exercised all nine core field types, key
  generation/customization, options, reordering, cross-section moves, SKU
  scope, and normal scrolling.
- Mobile QA at `390×844` verified compact controls, Required/Public usability,
  field movement/removal, and zero document horizontal overflow.
- The QA Product Type remained unsaved and was canceled; the saved-type list
  remained empty.

Screenshots:

- `/Users/radu/.dev-browser/tmp/products-embedded-type-fields-desktop.png`
- `/Users/radu/.dev-browser/tmp/products-embedded-type-fields-mobile.png`

Browser QA exposed and verified a final regression fix: embedded field updates
were being cloned from Vue reactive proxies with `structuredClone`, causing a
`DataCloneError`. The builder now crosses that reactive boundary through a
JSON-safe clone, covered by a full-hierarchy component test.
