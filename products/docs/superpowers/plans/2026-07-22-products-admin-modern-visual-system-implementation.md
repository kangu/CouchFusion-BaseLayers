# Products Admin Modern Visual System Implementation Plan

> **For Codex:** Execute this plan task-by-task using test-driven development and verify each batch before continuing.

**Goal:** Restyle every Products admin route as a simple, modern application UI while preserving all existing behavior and information architecture.

**Architecture:** Add one Products-owned, `.pa-frame`-scoped stylesheet for shared tokens and primitives, then simplify the scoped styles in existing pages and components to consume it. Keep all current Vue templates, state machines, stores, API calls, save/delete rules, and route contracts unless a small semantic class or wrapper is required for styling or accessibility.

**Tech stack:** Nuxt 4 layer, Vue 3 SFCs, TypeScript, CSS custom properties, Vitest, `@vue/test-utils`, Playwright/browser QA through the consuming app.

**Design specification:** `products/docs/superpowers/specs/2026-07-22-products-admin-modern-visual-system-design.md`

---

## Task 1: Establish the shared Products admin visual foundation

**Files:**

- Create: `products/app/assets/css/products-admin.css`
- Modify: `products/nuxt.config.ts`
- Modify: `products/app/components/editor/ProductAdminFrame.vue`
- Create: `products/tests/products-admin-visual-system.spec.ts`
- Test: `products/tests/admin-navigation.spec.ts`

### Step 1: Write the failing visual-system test

Add a source-level test which reads the layer configuration, frame, stylesheet, Products pages, and Products components. Assert that:

- `products/nuxt.config.ts` registers the shared stylesheet;
- the stylesheet is scoped beneath `.pa-frame` and contains the approved tokens;
- the frame exposes shared page-header, card, action, button, form-control, list-row, empty-state, status, and focus primitives;
- Products admin sources contain no `Georgia`, generic `serif`, rotated badge treatment, striped background, or legacy paper colors `#eee6da`, `#fff8ed`, and `#f3ece1` after the migration is complete.

Initially constrain the legacy-source assertion to `ProductAdminFrame.vue` so this task can become green independently; extend its source set in Tasks 2 and 3.

Run:

```bash
bun --cwd products test products/tests/products-admin-visual-system.spec.ts
```

Expected: FAIL because the shared stylesheet is absent.

### Step 2: Add and register the scoped stylesheet

Create `products-admin.css` with the approved tokens beneath `.pa-frame`:

```css
.pa-frame {
  --pa-page: #f6f7f9;
  --pa-surface: #fff;
  --pa-surface-muted: #f9fafb;
  --pa-text: #172033;
  --pa-text-muted: #667085;
  --pa-accent: #e35b16;
  --pa-accent-hover: #c9480d;
  --pa-accent-soft: #fff4e8;
  --pa-border: #e1e5ea;
  --pa-border-strong: #cfd5dc;
  --pa-danger: #b42318;
  --pa-danger-soft: #fff1f0;
  --pa-radius-sm: 0.5rem;
  --pa-radius: 0.75rem;
  --pa-radius-lg: 1rem;
  --pa-shadow-sm: 0 1px 3px rgb(16 24 40 / 8%);
  --pa-shadow: 0 4px 14px rgb(16 24 40 / 8%);
  --pa-focus: 0 0 0 3px rgb(227 91 22 / 20%);
}
```

Add shared primitives, all scoped beneath `.pa-frame`, for:

- `.pa-page-header`, `.pa-page-title`, `.pa-page-description`, `.pa-page-actions`;
- `.pa-card`, `.pa-panel`, `.pa-stack`, `.pa-grid`;
- `.pa-button`, `.pa-button--primary`, `.pa-button--secondary`, `.pa-button--danger`;
- inputs, selects, textareas, checkboxes, labels, help and validation copy;
- `.pa-list`, `.pa-list-item`, selected/current row state;
- `.pa-empty`, `.pa-status`, `.pa-alert`, `.pa-metrics`;
- mobile action wrapping, stacked workbenches, touch targets, and overflow protection.

Register the file in the layer's `css` configuration using `fileURLToPath(new URL(..., import.meta.url))` so consuming apps receive it automatically.

### Step 3: Simplify `ProductAdminFrame`

Keep the existing public props and slots. Replace editorial styling with:

- the shared sans-serif stack inherited from `admin_workspace`;
- soft gray page surface;
- compact header with title/description and wrapping actions;
- no thick black bars, display serif heading, or decorative eyebrow treatment;
- semantic spacing and a single subtle divider only where needed.

Preserve slot names and route-level rendering behavior.

### Step 4: Run focused tests

```bash
bun --cwd products test products/tests/products-admin-visual-system.spec.ts products/tests/admin-navigation.spec.ts
```

Expected: PASS.

### Step 5: Commit the foundation

```bash
git add products/app/assets/css/products-admin.css products/nuxt.config.ts products/app/components/editor/ProductAdminFrame.vue products/tests/products-admin-visual-system.spec.ts
git diff --cached --check
git commit -m "style(products): add modern admin visual foundation"
```

---

## Task 2: Restyle Types, Fragments, Fields, and the form builder

**Files:**

- Modify: `products/app/pages/admin/products/types.vue`
- Modify: `products/app/pages/admin/products/fragments.vue`
- Modify: `products/app/pages/admin/products/fields.vue`
- Modify: `products/app/components/builder/ProductTypeEditor.vue`
- Modify: `products/app/components/builder/ProductFormFragmentEditor.vue`
- Modify: `products/app/components/builder/ProductFieldEditor.vue`
- Modify: `products/app/components/builder/ProductFormBuilder.vue`
- Modify: `products/app/components/builder/ProductFormCategory.vue`
- Modify: `products/app/components/builder/ProductFormSection.vue`
- Modify: `products/app/components/builder/ProductFieldPlacement.vue`
- Modify: `products/tests/products-admin-visual-system.spec.ts`
- Test: existing `product-*-editor-component.spec.ts`, workbench, route, and form-builder tests

### Step 1: Extend the failing regression test

Add the three schema pages and all builder SFCs to the source scan. Add assertions for:

- shared list/card/button classes in each workbench;
- selected saved items retaining `aria-current`;
- renderer and other enum controls remaining native `<select>` elements;
- Required/Public controls remaining label-associated and adjacent;
- explicit New, Edit, Save/Add, Cancel, and Delete controls remaining present;
- no legacy typography, beige paper colors, thick/dashed decorative rules, rotated labels, or oversized display headings.

Run the new test and confirm it fails against current styles.

### Step 2: Restyle overview and editor workbenches

For Types, Fragments, and Fields:

- retain the existing overview-first and explicit-edit workflows;
- convert saved-item sidebars into white navigation cards with clean selectable rows;
- use an accent-soft selected row with text/shape indication and `aria-current`;
- convert overview/editor panels into white cards with compact sans-serif headings;
- preserve unsaved-state guards and button placement;
- keep Save/Add and Cancel reachable by normal document scrolling;
- use neutral secondary actions and restrained danger treatment for Delete.

Do not modify state transitions, data mapping, API calls, slug behavior, or overwrite semantics.

### Step 3: Restyle the form-builder hierarchy

Use spacing, indentation, muted backgrounds, and compact headings to express:

```text
Form
  Category
    Section
      Field placement / fragment
```

Remove paper metaphors, thick bars, dashed containers, serif headings, and excessive uppercase tracking. Keep every add/remove/move/select/visibility/required interaction and emitted event unchanged. Keep native form controls and at least 44px touch targets.

### Step 4: Run focused component and workbench tests

```bash
bun --cwd products test \
  products/tests/products-admin-visual-system.spec.ts \
  products/tests/product-type-editor-component.spec.ts \
  products/tests/product-form-fragment-editor-component.spec.ts \
  products/tests/product-field-editor-component.spec.ts \
  products/tests/product-type-workbench.spec.ts \
  products/tests/product-form-fragment-workbench.spec.ts \
  products/tests/product-field-workbench.spec.ts \
  products/tests/form-builder.spec.ts \
  products/tests/product-form-routes.spec.ts
```

Expected: PASS with no behavioral snapshots or assertions removed merely to accommodate styling.

### Step 5: Run component type/build verification and commit

```bash
bun --cwd products run build:components
git add products/app/pages/admin/products/{types,fragments,fields}.vue products/app/components/builder products/tests/products-admin-visual-system.spec.ts
git diff --cached --check
git commit -m "style(products): modernize schema workbenches"
```

---

## Task 3: Restyle the catalog, product editors, categories, and migrations

**Files:**

- Modify: `products/app/pages/admin/products/index.vue`
- Modify: `products/app/pages/admin/products/new.vue`
- Modify: `products/app/pages/admin/products/[id].vue`
- Modify: `products/app/pages/admin/products/categories.vue`
- Modify: `products/app/pages/admin/products/migrations.vue`
- Modify: `products/app/components/editor/ProductEditor.vue`
- Modify: `products/app/components/editor/ProductSkuEditor.vue`
- Modify: `products/app/components/editor/ProductInventoryEditor.vue`
- Modify: `products/app/components/editor/ProductCategoryPicker.vue`
- Modify: `products/app/components/editor/ProductDynamicField.vue`
- Modify: `products/app/components/fields/*.vue` only where shared control consistency requires it
- Modify: `products/tests/products-admin-visual-system.spec.ts`
- Test: catalog, editor, inventory, category, migration, renderer, and validation suites

### Step 1: Extend the failing regression test to all Products UI sources

Scan every Products admin page and Products-owned Vue component for the prohibited legacy treatments. Add source assertions that all route shells use the shared frame/card/action vocabulary and that product editor controls still expose their existing labels and semantics.

Run the test and confirm failure before changing these sources.

### Step 2: Restyle the catalog and product route shells

- Render the catalog as a white card with a compact header and one-pixel row dividers.
- Keep current search/filter/loading/error/empty and navigation behavior.
- Use semibold sans-serif product names and compact muted metadata.
- Apply the same page header and action patterns to new/edit routes.
- Preserve all URLs, query handling, route params, loading, and error behavior.

### Step 3: Restyle product, SKU, inventory, category, and dynamic-field editors

- replace numbered rails, rotated stamps, serif titles, beige surfaces, and thick bars;
- group related controls in white cards with compact headings and useful descriptions;
- use the shared input/select/textarea/checkbox and button styles;
- keep SKU/product commerce-mode behavior and every editor event unchanged;
- ensure dynamic renderers retain their existing registry and value contracts;
- stack grids and row actions safely at mobile widths.

### Step 4: Restyle Categories and Migrations

Keep the current two-column category workbench and migration workflow. Apply shared navigation-card, selected-row, form-card, alert, progress, and action patterns. Remove striped migration backgrounds and ornamental separators. Preserve confirmation, dry-run/migration, error, and completion logic.

### Step 5: Run focused tests

```bash
bun --cwd products test \
  products/tests/products-admin-visual-system.spec.ts \
  products/tests/catalog-errors.spec.ts \
  products/tests/catalog-routes.spec.ts \
  products/tests/product-editor.spec.ts \
  products/tests/product-inventory-editor.spec.ts \
  products/tests/category-tree.spec.ts \
  products/tests/category-routes.spec.ts \
  products/tests/migration-routes.spec.ts \
  products/tests/legacy-migration.spec.ts \
  products/tests/renderer-registry.spec.ts \
  products/tests/value-validation.spec.ts
bun --cwd products run build:components
```

Expected: PASS.

### Step 6: Commit the remaining UI migration

```bash
git add products/app/pages/admin/products products/app/components/editor products/app/components/fields products/tests/products-admin-visual-system.spec.ts
git diff --cached --check
git commit -m "style(products): modernize catalog and editors"
```

---

## Task 4: Verify responsive behavior, accessibility, and consumer integration

**Files:**

- Modify as required by QA: Products UI files from Tasks 1-3
- Create: `products/docs/implementation_results/2026-07-22-products-admin-modern-visual-system.md`

### Step 1: Run the complete Products test suite

```bash
bun --cwd products test
```

Expected: all test files pass, including the composed consumer production build.

### Step 2: Run repository hygiene checks

```bash
git diff --check
rg -n "Georgia|font-family:[^;]*(serif)|rotate\(|repeating-linear-gradient|#eee6da|#fff8ed|#f3ece1" products/app --glob '*.vue' --glob '*.css'
```

Expected: no matches for prohibited legacy treatments. Review any legitimate false positive rather than weakening the assertion silently.

### Step 3: Start or reuse the consuming app and authenticate

Use the app that imports the Products layer. If `/admin/**` is unauthenticated, establish a session in the same browser context using `POST /api/login-with-password`, asking the user for the password only if it is not already available in the running environment/session.

Do not persist fixture data unless it can be removed safely after verification.

### Step 4: Verify every route at desktop and mobile widths

Visit:

- `/admin/products`
- `/admin/products/new`
- an existing `/admin/products/:id` when safely available
- `/admin/products/categories`
- `/admin/products/migrations`
- `/admin/products/types`
- `/admin/products/fragments`
- `/admin/products/fields`

At approximately `1440x1000` and `390x844`, verify:

- modern sans-serif headings, soft gray page, white rounded cards, subtle borders/shadows;
- no thick decorative bars, beige paper panels, serif headings, striped backgrounds, or rotated badges;
- overview selection and explicit edit behavior remain correct;
- New, Edit, Save/Add, Cancel, Delete, migration, and catalog actions remain reachable;
- focus indicators are visible and native controls remain keyboard usable;
- touch targets are at least 44px and boolean label/copy stays adjacent;
- the document has no horizontal overflow;
- save buttons are reachable through normal scrolling.

Capture representative screenshots for desktop and mobile review.

### Step 5: Fix only verified visual/regression issues and rerun checks

For every fix, rerun the nearest focused test, then:

```bash
bun --cwd products test
git diff --check
```

### Step 6: Record the implementation result and commit

Create the result document with:

- scope and non-goals;
- files and shared tokens introduced;
- per-route visual changes;
- preserved behavior guarantees;
- exact automated test/build results;
- desktop/mobile browser QA results and any test-data cleanup;
- known limitations, if any.

Then commit:

```bash
git add products/app products/nuxt.config.ts products/tests/products-admin-visual-system.spec.ts products/docs/implementation_results/2026-07-22-products-admin-modern-visual-system.md
git diff --cached --check
git commit -m "docs(products): record modern admin redesign"
```

## Completion criteria

- Every `/admin/products/**` route uses the approved modern visual language.
- Existing workflows, persistence, routes, and API contracts are unchanged.
- Products styling remains scoped and does not alter unrelated admin pages.
- Desktop and mobile browser QA covers every Products route.
- The full Products suite and composed consumer build pass.
- The implementation result is persisted in `products/docs/implementation_results`.
