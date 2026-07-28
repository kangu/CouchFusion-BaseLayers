# Simplified Section and Field Add Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove section descriptions, make Add field create a default Text field directly, and remove Products-specific focus helper rings.

**Architecture:** Keep sections as ordered containers with a title and embedded fields. Default field creation at the builder boundary to `text`, while retaining the field type control inside each field editor. Remove only the shared focus-helper layer, leaving native focus and select-option state behavior intact.

**Tech Stack:** Nuxt 3/4 layer, Vue 3, TypeScript, Vitest, Vue Test Utils.

## Global Constraints

- Continue directly on the `products-layer` branch.
- Make a clean contract break; do not add compatibility or migration code for section descriptions.
- Persist task results under `products/docs/implementation_results/`.
- Do not modify consuming applications except for read-only build verification.

---

### Task 1: Remove section descriptions from the contract

**Files:**
- Modify: `products/tests/product-type-fields.spec.ts`
- Modify: `products/tests/product-editor.spec.ts`
- Modify: `products/tests/legacy-migration.spec.ts`
- Modify: `products/app/types/schema.ts`
- Modify: `products/app/utils/product-type-fields.ts`
- Modify: `products/app/utils/legacy-orders-mapping.ts`
- Modify: `products/app/components/editor/ProductEditor.vue`
- Modify: `products/tests/fixtures/product-type.ts`
- Modify: Product Type fixtures in remaining Products tests

**Interfaces:**
- Produces: `ProductTypeFormSection` with `id`, `title`, and `fields`.
- Removes: runtime and persistence consumption of `section.description`.

- [ ] **Step 1: Write failing contract, runtime, and migration assertions**

Update fixtures to omit `description`; assert section validation succeeds,
rendered forms omit legacy guidance text, and migration scaffold sections do
not own `description`.

- [ ] **Step 2: Run focused tests and verify RED**

Run:

```bash
npx vitest run products/tests/product-type-fields.spec.ts products/tests/product-editor.spec.ts products/tests/legacy-migration.spec.ts
```

Expected: type/runtime/migration assertions fail while active code still
requires or renders section descriptions.

- [ ] **Step 3: Implement the clean contract removal**

Delete the section description property, validation, migration values, and
runtime rendering. Update all active test fixtures to the new section shape.

- [ ] **Step 4: Run focused tests and verify GREEN**

Run the focused command from Step 2. Expected: PASS.

### Task 2: Make field creation a single action

**Files:**
- Modify: `products/tests/form-builder.spec.ts`
- Modify: `products/app/components/builder/ProductFormSection.vue`
- Modify: `products/app/components/builder/ProductFormBuilder.vue`
- Modify: `products/app/utils/form-builder.ts`

**Interfaces:**
- `addProductTypeField(form, sectionId)` creates a Text field.
- `ProductFormSection` emits `add-field` without a payload.

- [ ] **Step 1: Write the failing builder test**

Assert that the section-level field type picker is absent and clicking Add
field creates `field-1` with `fieldType: "text"`.

- [ ] **Step 2: Run the focused builder test and verify RED**

Run:

```bash
npx vitest run products/tests/form-builder.spec.ts
```

Expected: FAIL because the picker exists and the add event expects a type.

- [ ] **Step 3: Implement default Text creation**

Remove the section picker and local selection state. Default
`addProductTypeField` to `"text"` and simplify the builder event chain.

- [ ] **Step 4: Run the focused builder test and verify GREEN**

Run the command from Step 2. Expected: PASS.

### Task 3: Remove focus helper styling

**Files:**
- Modify: `products/tests/products-admin-visual-system.spec.ts`
- Modify: `products/app/assets/css/products-admin.css`

**Interfaces:**
- Removes: `--pa-focus` and the shared control/label focus box-shadow rule.
- Retains: native focus behavior and select option state styling.

- [ ] **Step 1: Write the failing visual-system assertion**

Assert the stylesheet does not contain `--pa-focus`,
`label:has(input:focus-visible)`, or `box-shadow: var(--pa-focus)`.

- [ ] **Step 2: Run the visual-system test and verify RED**

Run:

```bash
npx vitest run products/tests/products-admin-visual-system.spec.ts
```

Expected: FAIL while the helper token and rules remain.

- [ ] **Step 3: Remove the helper token and rule**

Delete the custom focus token and shared box-shadow selector without changing
picker option state styles.

- [ ] **Step 4: Run the visual-system test and verify GREEN**

Run the command from Step 2. Expected: PASS.

### Task 4: Documentation and full verification

**Files:**
- Create: `products/docs/implementation_results/2026-07-28-simplified-section-field-add.md`
- Modify: current Products architecture/adoption docs only where they describe section guidance.

**Interfaces:**
- Documents the new section contract and one-click field creation behavior.

- [ ] **Step 1: Scan active source and current docs**

Run:

```bash
rg -n "Optional section guidance|section\\.description|--pa-focus|label:has\\(input:focus-visible\\)|field-type-\\$\\{section\\.id\\}" products --glob '!docs/specifications/**' --glob '!docs/implementation_results/**' --glob '!docs/superpowers/**'
```

Expected: no matches.

- [ ] **Step 2: Run all Products tests**

Run:

```bash
npx vitest run products/tests
```

Expected: all Products tests pass.

- [ ] **Step 3: Run consumer production build**

Use the existing consuming-app verification command documented in the latest
Products implementation result. Expected: build succeeds.

- [ ] **Step 4: Record the result**

Write the changed behavior, verification evidence, and any environment caveats
to the implementation result.

