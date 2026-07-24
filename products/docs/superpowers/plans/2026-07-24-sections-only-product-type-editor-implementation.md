# Sections-only Product Type Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace visual form categories with direct Product Type sections and move Product Type creation and editing to dedicated full-width admin pages.

**Architecture:** `ProductTypeDocument.form.sections` becomes the only embedded form hierarchy. A browse-only overview component remains on `/admin/products/types`; a focused editor component is shared by `/admin/products/types/new` and `/admin/products/types/:id/edit`. Runtime product rendering, validation, public mapping, persistence recognition, and legacy migration all consume the same sections-only contract.

**Tech Stack:** Nuxt 3/4 pages and auto-imports, Vue 3 Composition API, Pinia, TypeScript, CouchDB-backed server services, Vitest, Vue Test Utils.

## Global Constraints

- Work directly on the existing `products-layer` branch in `/Users/radu/Projects/nuxt-apps/layers`.
- Preserve storefront categories, simple/variant commerce semantics, inventory behavior, and public route response shapes.
- Preserve unknown stored dynamic values.
- Retain revision-aware atomic Product Type CRUD and existing conflict/protection errors.
- Do not add a category compatibility reader, conversion route, draft lifecycle, publication lifecycle, or schema versioning.
- Historical specifications and implementation results remain historical records.
- Add tests before production behavior.
- Persist the final result in `products/docs/implementation_results/`.

---

### Task 1: Change the embedded form contract to sections

**Files:**
- Modify: `products/app/types/schema.ts`
- Modify: `products/app/utils/product-type-editor.ts`
- Modify: `products/app/utils/product-type-fields.ts`
- Modify: `products/app/utils/form-builder.ts`
- Modify: `products/tests/fixtures/product-type.ts`
- Modify: `products/tests/product-type-editor.spec.ts`
- Modify: `products/tests/product-type-fields.spec.ts`
- Modify: `products/tests/form-builder.spec.ts`
- Modify: `products/tests/schema-admin-service.spec.ts`

**Interfaces:**
- Produces: `ProductTypeForm = { sections: ProductTypeFormSection[] }`
- Produces: `flattenProductTypeFields(form): ProductTypeField[]`
- Produces: immutable field mutation helpers operating directly on `form.sections`
- Consumes: existing `ProductTypeField` and `ProductTypeFormSection`

- [ ] **Step 1: Write failing tests for the new form shape**

Change the fixture and focused expectations to construct:

```ts
export const embeddedForm = (
  fields: ProductTypeField[] = [],
): ProductTypeForm => ({
  sections: [{
    id: "main",
    title: "Main",
    description: "",
    fields,
  }],
});
```

Assert new drafts use `form: { sections: [] }`, flattening returns fields from
direct sections, validation rejects missing/duplicate section IDs, and a
category-shaped document is ignored by the Product Type admin service.

- [ ] **Step 2: Run focused tests and verify the expected failure**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/product-type-editor.spec.ts \
  products/tests/product-type-fields.spec.ts \
  products/tests/form-builder.spec.ts \
  products/tests/schema-admin-service.spec.ts
```

Expected: FAIL because `ProductTypeForm` and active utilities still require
`categories`.

- [ ] **Step 3: Implement the sections-only types and utilities**

Replace the form types with:

```ts
export interface ProductTypeFormSection {
  id: string;
  title: string;
  description: string;
  fields: ProductTypeField[];
}

export interface ProductTypeForm {
  sections: ProductTypeFormSection[];
}
```

Delete `ProductTypeFormCategory`. Update draft creation:

```ts
form: { sections: [] },
```

Flatten fields directly:

```ts
export const flattenProductTypeFields = (
  form: ProductTypeForm,
): ProductTypeField[] =>
  form.sections.flatMap((section) => section.fields);
```

Validate `form.sections`, globally unique section IDs, globally unique field
IDs/keys, and all existing field constraints. Update all immutable builder
helpers to find fields and target sections directly in `draft.sections`.

- [ ] **Step 4: Run focused tests and verify they pass**

Run the command from Step 2.

Expected: all four focused files PASS.

- [ ] **Step 5: Commit the contract refactor**

```bash
git add products/app/types/schema.ts \
  products/app/utils/product-type-editor.ts \
  products/app/utils/product-type-fields.ts \
  products/app/utils/form-builder.ts \
  products/tests/fixtures/product-type.ts \
  products/tests/product-type-editor.spec.ts \
  products/tests/product-type-fields.spec.ts \
  products/tests/form-builder.spec.ts \
  products/tests/schema-admin-service.spec.ts
git commit -m "refactor(products): flatten type forms to sections"
```

---

### Task 2: Replace the category builder with a direct section builder

**Files:**
- Modify: `products/app/components/builder/ProductFormBuilder.vue`
- Modify: `products/app/components/builder/ProductFormSection.vue`
- Delete: `products/app/components/builder/ProductFormCategory.vue`
- Modify: `products/tests/form-builder.spec.ts`
- Modify: `products/tests/products-admin-visual-system.spec.ts`

**Interfaces:**
- Consumes: `ProductTypeForm.sections`
- Produces: `ProductFormBuilder` emitting immutable `update:modelValue`
- Preserves: `ProductFormSection` field editing and cross-section movement

- [ ] **Step 1: Write failing component tests for direct sections**

Mount the builder with:

```ts
const form = (): ProductTypeForm => ({
  sections: [
    { id: "section-1", title: "Identity", description: "", fields: [] },
    { id: "section-2", title: "Details", description: "", fields: [] },
  ],
});
```

Assert:

```ts
await wrapper.get('[data-testid="add-section"]').trigger("click");
expect(lastUpdate.sections).toHaveLength(3);
expect(wrapper.text()).not.toContain("Visual category");
expect(wrapper.find('[data-testid="add-category"]').exists()).toBe(false);
```

Keep assertions for field addition, label-to-key updates, section/field
reordering, cross-section movement, removal, and readonly controls.

- [ ] **Step 2: Run the builder tests and verify failure**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/form-builder.spec.ts \
  products/tests/products-admin-visual-system.spec.ts
```

Expected: FAIL because the builder still renders and mutates categories.

- [ ] **Step 3: Implement a direct section canvas**

Make `ProductFormBuilder`:

```vue
<header class="pfb-builder__masthead">
  <div>
    <p>Product form</p>
    <h2>Sections and fields</h2>
    <span>Fields live directly inside this Product Type.</span>
  </div>
  <button type="button" data-testid="add-section" @click="addSection">
    Add section
  </button>
</header>
```

Render `modelValue.sections` directly. Generate globally unique
`section-${sequence}` IDs, update/remove/reorder direct sections, derive
section-picker labels from section titles, and display a sections-only empty
state. Delete `ProductFormCategory.vue`.

- [ ] **Step 4: Run builder tests and verify they pass**

Run the command from Step 2.

Expected: both files PASS.

- [ ] **Step 5: Commit the builder simplification**

```bash
git add products/app/components/builder/ProductFormBuilder.vue \
  products/app/components/builder/ProductFormSection.vue \
  products/app/components/builder/ProductFormCategory.vue \
  products/tests/form-builder.spec.ts \
  products/tests/products-admin-visual-system.spec.ts
git commit -m "refactor(products): build type forms from sections"
```

---

### Task 3: Update runtime consumers, persistence recognition, and migration

**Files:**
- Modify: `products/app/components/editor/ProductEditor.vue`
- Modify: `products/app/utils/legacy-orders-mapping.ts`
- Modify: `products/server/services/catalog-service.ts`
- Modify: `products/server/services/migration-service.ts`
- Modify: `products/utils/design-documents.ts`
- Modify: `products/tests/product-editor.spec.ts`
- Modify: `products/tests/public-mapping.spec.ts`
- Modify: `products/tests/catalog-service.spec.ts`
- Modify: `products/tests/database.spec.ts`
- Modify: `products/tests/legacy-migration.spec.ts`
- Modify: other focused tests containing active `form.categories` fixtures

**Interfaces:**
- Consumes: `ProductTypeDocument.form.sections`
- Preserves: public catalog response shape and unknown dynamic values
- Produces: legacy migration Product Type with direct embedded sections

- [ ] **Step 1: Write failing runtime and migration assertions**

Update fixtures to sections-only and assert:

```ts
expect(wrapper.findAll(".pe-form-section")).toHaveLength(2);
expect(migratedType.form).toEqual({
  sections: expect.arrayContaining([
    expect.objectContaining({ fields: expect.any(Array) }),
  ]),
});
expect(migratedType.form).not.toHaveProperty("categories");
```

Update database/design-document expectations so Product Type views require
`doc.form.sections` rather than `doc.form.categories`.

- [ ] **Step 2: Run focused runtime tests and verify failure**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/product-editor.spec.ts \
  products/tests/public-mapping.spec.ts \
  products/tests/catalog-service.spec.ts \
  products/tests/database.spec.ts \
  products/tests/legacy-migration.spec.ts
```

Expected: FAIL at remaining category-shaped readers or generated documents.

- [ ] **Step 3: Implement direct section consumption**

Render sections directly in `ProductEditor.vue`:

```vue
<section
  v-for="(section, sectionIndex) in productType.form.sections"
  :key="section.id"
  class="pe-card pa-card pe-form-section"
>
  <div class="pe-section-body">
    <p class="pe-eyebrow">Product section</p>
    <h2>{{ section.title }}</h2>
    <p v-if="section.description" class="pe-description">
      {{ section.description }}
    </p>
    <div class="pe-fields-grid">
      <ProductDynamicField
        v-for="field in section.fields.filter(
          item => item.visible && item.scope === 'product'
        )"
        :key="field.id"
        :field="field"
      />
    </div>
  </div>
</section>
```

Update form availability checks, CouchDB view predicates, and legacy migration
generation to use `sections`. Keep public selection based on embedded fields
marked `public`.

- [ ] **Step 4: Search active source for category-shaped form access**

Run:

```bash
rg -n "form\\.categories|\\.categories\\.flatMap|visual categor|Form category" \
  products/app products/server products/utils products/tests
```

Expected: no active visual-form category access. Storefront category references
such as `categoryIds`, `ProductCategoryPicker`, and category APIs remain.

- [ ] **Step 5: Run runtime tests and verify they pass**

Run the command from Step 2.

Expected: all focused runtime and migration files PASS.

- [ ] **Step 6: Commit runtime and migration changes**

```bash
git add products/app/components/editor/ProductEditor.vue \
  products/app/utils/legacy-orders-mapping.ts \
  products/server/services/catalog-service.ts \
  products/server/services/migration-service.ts \
  products/utils/design-documents.ts \
  products/tests
git commit -m "refactor(products): consume sections-only type forms"
```

---

### Task 4: Split the browse overview from the full-width editor

**Files:**
- Create: `products/app/components/builder/ProductTypeOverview.vue`
- Refactor: `products/app/components/builder/ProductTypeEditor.vue`
- Modify: `products/app/pages/admin/products/types.vue`
- Create: `products/app/pages/admin/products/types/new.vue`
- Create: `products/app/pages/admin/products/types/[id]/edit.vue`
- Modify: `products/app/utils/product-type-workbench.ts`
- Modify: `products/tests/product-type-editor-component.spec.ts`
- Create: `products/tests/product-type-admin-pages.spec.ts`

**Interfaces:**
- `ProductTypeOverview` props: `selectedType`, `savedTypes`; emits `select`,
  `edit`, `create`
- `ProductTypeEditor` props: `modelValue`, `saving`, `deleting`, `error`; emits
  `update:modelValue`
- New page persists via `store.saveType(draft)` and navigates to
  `/admin/products/types?type=<saved-id>`
- Edit page loads by route ID, clones with `cloneProductTypeForEditing`, saves
  or deletes through the existing store, and returns to the overview

- [ ] **Step 1: Write failing overview and editor component tests**

Assert the overview:

```ts
expect(wrapper.get('[data-testid="summary-sections"]').text()).toContain("2");
expect(wrapper.find('[data-testid="summary-categories"]').exists()).toBe(false);
await wrapper.get('[data-testid="edit-type"]').trigger("click");
expect(wrapper.emitted("edit")).toEqual([[selected.id]]);
```

Assert the focused editor contains identity fields and
`ProductFormBuilder`, but no saved-type list or two-column workbench.

- [ ] **Step 2: Write failing route contract tests**

Read the three page files and assert:

```ts
expect(typesPage).toContain("ProductTypeOverview");
expect(typesPage).not.toContain('v-model="draft"');
expect(newPage).toContain("createProductTypeDraft");
expect(newPage).toContain("ProductTypeEditor");
expect(editPage).toContain("cloneProductTypeForEditing");
expect(editPage).toContain("ProductTypeEditor");
```

Also assert the new and edit pages use `layout: "admin-workspace"` and the
same admin middleware/role metadata.

- [ ] **Step 3: Run route and component tests and verify failure**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/product-type-editor-component.spec.ts \
  products/tests/product-type-admin-pages.spec.ts
```

Expected: FAIL because the overview/editor are still combined and routes do
not exist.

- [ ] **Step 4: Implement the browse-only overview**

Move the saved-type list and read-only summary into
`ProductTypeOverview.vue`. Count:

```ts
const summary = computed(() => ({
  sections: props.selectedType?.form.sections.length ?? 0,
  fields: props.selectedType
    ? flattenProductTypeFields(props.selectedType.form).length
    : 0,
}));
```

Make **New type** navigate to `/admin/products/types/new`, selection update the
current overview, and **Edit type** navigate to
`/admin/products/types/${encodeURIComponent(id)}/edit`. Initialize selection
from `route.query.type` when valid, otherwise select the first saved type.

- [ ] **Step 5: Implement the focused full-width editor**

Keep identity, dynamic slug behavior, commerce mode, error display, and
`ProductFormBuilder` in `ProductTypeEditor.vue`. Remove saved-type props,
selection locks, summary markup, and persistence action emits. Page headers
own **Add/Save type**, **Cancel**, and **Delete type** actions.

Use one-column full-width editor styles:

```css
.type-editor {
  display: grid;
  gap: 1.25rem;
  width: 100%;
}

.identity-fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
}

@media (max-width: 760px) {
  .identity-fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
```

- [ ] **Step 6: Implement new and edit pages**

`new.vue` creates the next deterministic unsaved type after loading the store,
saves through `store.saveType`, and cancels with:

```ts
await navigateTo("/admin/products/types");
```

`[id]/edit.vue` loads the store, finds `route.params.id`, clones it, preserves
the working copy on errors, and displays:

```vue
<div v-if="!store.loading && !draft" class="pa-empty" data-testid="type-not-found">
  <strong>Product type not found</strong>
  <NuxtLink to="/admin/products/types">Back to Product types</NuxtLink>
</div>
```

Successful save navigates to:

```ts
await navigateTo({
  path: "/admin/products/types",
  query: { type: saved.id },
});
```

Delete retains the existing confirmation and reference protection.

- [ ] **Step 7: Run route and component tests and verify they pass**

Run the command from Step 3.

Expected: both files PASS.

- [ ] **Step 8: Commit the dedicated editor routes**

```bash
git add products/app/components/builder/ProductTypeOverview.vue \
  products/app/components/builder/ProductTypeEditor.vue \
  products/app/pages/admin/products/types.vue \
  products/app/pages/admin/products/types/new.vue \
  products/app/pages/admin/products/types/[id]/edit.vue \
  products/app/utils/product-type-workbench.ts \
  products/tests/product-type-editor-component.spec.ts \
  products/tests/product-type-admin-pages.spec.ts
git commit -m "feat(products): move type editing to full-width pages"
```

---

### Task 5: Update current documentation and layer guidance

**Files:**
- Modify: `products/agents.md`
- Modify: `products/docs/README.md`
- Modify: `products/docs/getting-started-new-app.md`
- Modify: `products/docs/consumer-adoption-checklist.md`
- Create: `products/docs/implementation_results/2026-07-24-sections-only-product-type-editor.md`
- Modify: `products/docs/superpowers/specs/2026-07-24-sections-only-product-type-editor-design.md`

**Interfaces:**
- Documents: sections-only contract and the three Product Type admin routes
- Preserves: historical documents as unchanged historical records

- [ ] **Step 1: Update current guidance**

Document the form contract:

```text
Product Type
└── sections
    └── embedded core fields
```

Document the authoring flow:

```text
Product types → New type → sections → fields → Add type
Product types → select saved type → Edit type → Save type
```

Update admin route guidance with:

```text
/admin/products/types
/admin/products/types/new
/admin/products/types/:id/edit
```

Mark the design status `Implemented` and record implementation, verification,
browser QA, clean-break implications, and commit references in the result.

- [ ] **Step 2: Scan current guidance and active source**

Run:

```bash
rg -n "visual categories|form categories|categories → sections|categories, sections|form\\.categories" \
  products/agents.md \
  products/docs/README.md \
  products/docs/getting-started-new-app.md \
  products/docs/consumer-adoption-checklist.md \
  products/app products/server products/utils
```

Expected: no references to the removed visual-form category model. Storefront
category documentation remains and explicitly identifies storefront taxonomy.

- [ ] **Step 3: Commit current documentation**

```bash
git add products/agents.md \
  products/docs/README.md \
  products/docs/getting-started-new-app.md \
  products/docs/consumer-adoption-checklist.md \
  products/docs/implementation_results/2026-07-24-sections-only-product-type-editor.md \
  products/docs/superpowers/specs/2026-07-24-sections-only-product-type-editor-design.md
git commit -m "docs(products): document sections-only type authoring"
```

---

### Task 6: Full verification and authenticated browser QA

**Files:**
- Modify only if verification exposes a regression: the smallest relevant
  active source, test, or current documentation file

**Interfaces:**
- Verifies: Products and Orders compatibility, consumer build, desktop/mobile
  admin behavior, and clean working tree

- [ ] **Step 1: Run formatting and boundary checks**

Run:

```bash
git diff --check
rg -n "form\\.categories|visual categor|ProductTypeFormCategory" \
  products/app products/server products/utils products/tests
```

Expected: `git diff --check` exits 0 and the source/test scan returns no active
visual-form category references.

- [ ] **Step 2: Run the complete Products and Orders suites**

Run:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
```

Expected: all test files and tests PASS, including the composed consumer build.

- [ ] **Step 3: Test the authenticated consumer at desktop width**

Use the existing consumer app with the `radu / sirius` session. At
`1440×1000` verify:

- Product Types overview selects and summarizes a saved type without editing;
- **New type** opens `/admin/products/types/new`;
- **Edit type** opens `/admin/products/types/:id/edit`;
- the editor uses the full content width;
- sections can be added, edited, reordered, and removed;
- all nine core field types can be added;
- fields can be reordered and moved between sections;
- label-to-key, manual key, options, flags, widths, and forced SKU scope work;
- save buttons are reachable through normal page scrolling.

- [ ] **Step 4: Test the authenticated consumer at mobile width**

At `390×844` verify:

- no horizontal document overflow;
- identity inputs stack;
- compact native/custom pickers remain usable;
- section/field controls remain reachable;
- save and cancel remain reachable through normal page scrolling.

- [ ] **Step 5: Leave no QA data**

Cancel the unsaved QA draft. If a temporary saved type was required to verify
the edit route, delete it after verification and confirm the saved-type list is
back to its original state.

- [ ] **Step 6: Record final verification evidence**

Update
`products/docs/implementation_results/2026-07-24-sections-only-product-type-editor.md`
with exact test counts, build result, viewport sizes, and QA cleanup result.
Commit only if this evidence changed after Task 5:

```bash
git add products/docs/implementation_results/2026-07-24-sections-only-product-type-editor.md
git commit -m "docs(products): record sections-only editor verification"
```

- [ ] **Step 7: Confirm the final repository state**

Run:

```bash
git status --short --branch
git log --oneline -8
```

Expected: branch `products-layer`, no uncommitted changes, and the sections-only
implementation commits visible.

