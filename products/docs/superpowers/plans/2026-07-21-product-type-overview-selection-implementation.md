# Product Type Overview and Explicit Editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the misleading saved-type dropdown with an automatically selected read-only summary list and require an explicit action before editing a saved type.

**Architecture:** The product-types page keeps browsing state (`selectedTypeId`) separate from editable state (`draft`). A pure selection helper provides deterministic initial/remaining selection, while `ProductTypeEditor` renders the master list, read-only summary, and explicit editing surface from separate props. Saved objects are cloned only when **Edit type** is clicked.

**Tech Stack:** Nuxt 3/4 layer, Vue 3 Composition API, TypeScript, Pinia, Vitest, Vue Test Utils, jsdom.

## Global Constraints

- Select the first saved type automatically for read-only viewing after workspace loading.
- Selecting a saved type must never create or mutate an editable draft.
- Render saved types as an accessible vertical item list, not a native select.
- Show name, slug, commerce mode, fragment count, category count, section count, and field count in summary mode.
- Require **Edit type** before a saved type becomes editable.
- **Cancel editing** discards the isolated draft; save/delete/add controls appear only in their applicable editing state.
- Disable saved-type navigation while a draft is open so edits cannot be silently discarded.
- **New type** opens an unsaved editable form and clears saved selection.
- Preserve the existing editorial styling, mobile stacking, other layers, and consuming repositories.
- Persist the result in `products/docs/implementation_results`.

## File structure

- `products/app/utils/product-type-workbench.ts` — deterministic selection policy.
- `products/tests/product-type-workbench.spec.ts` — selection policy tests.
- `products/app/components/builder/ProductTypeEditor.vue` — list, summary, and explicit editor states.
- `products/tests/product-type-editor-component.spec.ts` — component behavior.
- `products/app/pages/admin/products/types.vue` — async selection and draft transitions.
- `products/docs/implementation_results/2026-07-21-product-type-overview-selection.md` — outcome and evidence.

---

### Task 1: Add deterministic saved-type selection

**Files:**
- Create: `products/app/utils/product-type-workbench.ts`
- Create: `products/tests/product-type-workbench.spec.ts`

**Interfaces:**
- Produces `chooseProductTypeId(types: ProductTypeDocument[], preferredId?: string | null): string | null`.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";
import { createProductTypeDraft } from "../app/utils/product-type-editor";
import { chooseProductTypeId } from "../app/utils/product-type-workbench";

const saved = (sequence: number) => ({
  ...createProductTypeDraft(sequence),
  _rev: `${sequence}-type`,
});

describe("product type workbench selection", () => {
  it("selects the first saved type without a preferred type", () => {
    expect(chooseProductTypeId([saved(2), saved(3)])).toBe("product-type-2");
  });

  it("retains a valid preferred type", () => {
    expect(chooseProductTypeId([saved(1), saved(2)], "product-type-2"))
      .toBe("product-type-2");
  });

  it("falls back after deletion and returns null for an empty list", () => {
    expect(chooseProductTypeId([saved(1)], "deleted")).toBe("product-type-1");
    expect(chooseProductTypeId([], "deleted")).toBeNull();
  });
});
```

- [ ] **Step 2: Verify red**

Run `bunx vitest --config vitest.config.ts products/tests/product-type-workbench.spec.ts`.
Expected: FAIL because the utility does not exist.

- [ ] **Step 3: Implement the minimal helper**

```ts
import type { ProductTypeDocument } from "../types/schema";

export const chooseProductTypeId = (
  types: ProductTypeDocument[],
  preferredId?: string | null,
): string | null => {
  if (preferredId && types.some((type) => type.id === preferredId)) return preferredId;
  return types[0]?.id ?? null;
};
```

- [ ] **Step 4: Verify green and commit**

Run the Step 2 command. Expected: 1 file and 3 tests pass.

```bash
git add products/app/utils/product-type-workbench.ts products/tests/product-type-workbench.spec.ts
git commit -m "test(products): define type overview selection policy"
```

---

### Task 2: Build the saved-type list and summary/editor states

**Files:**
- Modify: `products/app/components/builder/ProductTypeEditor.vue`
- Modify: `products/tests/product-type-editor-component.spec.ts`

**Interfaces:**
- Add prop `selectedType: ProductTypeDocument | null`.
- Add emits `edit` and `cancel`; retain `select`, `save`, `delete`, and `update:modelValue`.

- [ ] **Step 1: Update the mount helper and write failing list tests**

```ts
const mountEditor = ({ modelValue = null, selectedType = null, savedTypes = [] } = {}) =>
  mount(ProductTypeEditor, {
    props: { modelValue, selectedType, savedTypes, fields: [], fragments: [] },
    global: { stubs: { ProductFormBuilder: true } },
  });

it("renders saved types as selectable list items", async () => {
  const wrapper = mountEditor({ selectedType: first, savedTypes: [first, second] });
  expect(wrapper.find("select[data-testid='saved-types']").exists()).toBe(false);
  const items = wrapper.findAll("[data-testid='saved-type-item']");
  expect(items).toHaveLength(2);
  expect(items[0]!.attributes("aria-current")).toBe("true");
  await items[1]!.trigger("click");
  expect(wrapper.emitted("select")?.at(-1)).toEqual([second.id]);
});
```

- [ ] **Step 2: Write failing summary and edit tests**

```ts
it("shows summary metrics without an editable form", () => {
  const wrapper = mountEditor({ selectedType: typeWithOneCategoryTwoSections });
  expect(wrapper.get("[data-testid='type-summary']").text()).toContain("Subscription");
  expect(wrapper.get("[data-testid='summary-fragments']").text()).toContain("2");
  expect(wrapper.get("[data-testid='summary-categories']").text()).toContain("1");
  expect(wrapper.get("[data-testid='summary-sections']").text()).toContain("2");
  expect(wrapper.get("[data-testid='summary-fields']").text()).toContain("3");
  expect(wrapper.find("product-form-builder-stub").exists()).toBe(false);
});

it("requires an explicit edit action", async () => {
  const wrapper = mountEditor({ selectedType: first, savedTypes: [first] });
  await wrapper.get("[data-testid='edit-type']").trigger("click");
  expect(wrapper.emitted("edit")).toHaveLength(1);
});
```

- [ ] **Step 3: Run the component test and verify red**

Run `bunx vitest --config vitest.config.ts products/tests/product-type-editor-component.spec.ts`.
Expected: FAIL because the select remains and summary/edit states do not exist.

- [ ] **Step 4: Implement the list and summary computations**

```ts
const summary = computed(() => {
  const categories = props.selectedType?.resolvedLayout.categories ?? [];
  return {
    fragments: props.selectedType?.fragmentIds.length ?? 0,
    categories: categories.length,
    sections: categories.reduce((total, category) => total + category.sections.length, 0),
    fields: props.selectedType ? Object.keys(props.selectedType.definitions).length : 0,
  };
});
```

```vue
<div class="saved-type-list" data-testid="saved-type-list">
  <button
    v-for="type in savedTypes"
    :key="type.id"
    data-testid="saved-type-item"
    type="button"
    :aria-current="selectedType?.id === type.id ? 'true' : undefined"
    :disabled="Boolean(modelValue)"
    @click="emit('select', type.id)"
  >
    <strong>{{ type.name }}</strong>
    <span>{{ type.commerceMode }}</span>
  </button>
  <p v-if="!savedTypes.length">No saved types yet.</p>
</div>
```

When `!modelValue && selectedType`, render the seven requested summary values and
an **Edit type** button. When both values are null, retain the empty panel.

- [ ] **Step 5: Write the failing explicit-edit safety test**

```ts
it("locks navigation and exposes explicit draft actions while editing", async () => {
  const wrapper = mountEditor({
    selectedType: first,
    modelValue: structuredClone(first),
    savedTypes: [first],
  });
  expect(wrapper.get("[data-testid='saved-type-item']").attributes("disabled"))
    .toBeDefined();
  expect(wrapper.get("[data-testid='save-type']").text()).toBe("Save type");
  expect(wrapper.get("[data-testid='delete-type']").exists()).toBe(true);
  await wrapper.get("[data-testid='cancel-editing']").trigger("click");
  expect(wrapper.emitted("cancel")).toHaveLength(1);
});
```

- [ ] **Step 6: Complete and style the editing branch**

Move the existing name, slug, commerce mode, fragments, form actions, and
`ProductFormBuilder` into the `modelValue` branch. Add:

```vue
<button
  data-testid="cancel-editing"
  type="button"
  :disabled="saving || deleting"
  @click="emit('cancel')"
>
  Cancel editing
</button>
```

Keep a two-column workbench. Style list items with fine rules, visible focus,
and orange selected state. Style the summary as a warm paper panel with a mode
badge and four-cell metric grid. Stack list above detail at the current mobile breakpoint.

- [ ] **Step 7: Verify green and commit**

Run the Step 3 command. Expected: all component tests pass without Vue warnings.

```bash
git add products/app/components/builder/ProductTypeEditor.vue products/tests/product-type-editor-component.spec.ts
git commit -m "feat(products): add product type overview list"
```

---

### Task 3: Separate page browsing from explicit editing

**Files:**
- Modify: `products/app/pages/admin/products/types.vue`
- Modify: `products/tests/product-type-workbench.spec.ts`

**Interfaces:**
- Consume `chooseProductTypeId()`.
- Maintain `selectedTypeId`, computed `selectedType`, and nullable `draft` separately.

- [ ] **Step 1: Document post-save selection in the helper test**

```ts
it("selects a newly saved preferred type", () => {
  expect(chooseProductTypeId([saved(1), saved(4)], "product-type-4"))
    .toBe("product-type-4");
});
```

Run the Task 1 command. Expected: PASS; this documents the transition policy.

- [ ] **Step 2: Implement initial selection and explicit editing**

```ts
const selectedTypeId = ref<string | null>(null);
const selectedType = computed(() =>
  store.productTypes.find((type) => type.id === selectedTypeId.value) ?? null,
);

onMounted(async () => {
  await store.loadWorkspace();
  selectedTypeId.value = chooseProductTypeId(store.productTypes);
});

const selectType = (id: string) => {
  if (draft.value) return;
  selectedTypeId.value = chooseProductTypeId(store.productTypes, id);
};

const editType = () => {
  if (selectedType.value) draft.value = structuredClone(selectedType.value);
};

const cancelEditing = () => {
  error.value = "";
  draft.value = null;
};
```

Update `createType()` to clear `selectedTypeId` before creating the new draft.

- [ ] **Step 3: Return saves and deletes to summary mode**

```ts
const saved = await store.saveType(draft.value);
selectedTypeId.value = saved.id;
draft.value = null;
```

After deletion, clear the draft and call
`chooseProductTypeId(store.productTypes)` to select the first remaining type.
Retain the draft and error message on failure.

- [ ] **Step 4: Wire the component contract**

```vue
<ProductTypeEditor
  v-model="draft"
  :selected-type="selectedType"
  :saved-types="store.productTypes"
  :fields="store.fields"
  :fragments="store.fragments"
  :saving="store.saving"
  :deleting="store.deleting"
  :error="error"
  @select="selectType"
  @edit="editType"
  @cancel="cancelEditing"
  @save="save"
  @delete="remove"
/>
```

- [ ] **Step 5: Run focused tests and commit**

```bash
bunx vitest --config vitest.config.ts products/tests/product-type-workbench.spec.ts products/tests/product-type-editor-component.spec.ts
git add products/app/pages/admin/products/types.vue products/tests/product-type-workbench.spec.ts
git commit -m "fix(products): separate type browsing from editing"
```

Expected: both test files pass.

---

### Task 4: Document and verify the delivered interaction

**Files:**
- Create: `products/docs/implementation_results/2026-07-21-product-type-overview-selection.md`
- Modify only files implicated by verified failures.

- [ ] **Step 1: Write the implementation result**

Record the async-select root cause, list/summary behavior, explicit edit/cancel
transitions, locked navigation safety, changed files, and verification evidence.

- [ ] **Step 2: Run focused and complete verification**

```bash
bunx vitest --config vitest.config.ts products/tests/product-type-workbench.spec.ts products/tests/product-type-editor-component.spec.ts
bunx vitest --config vitest.config.ts products/tests orders/tests
git diff --check
git status --short
```

Expected: all tests pass, including the composed Nuxt build; no whitespace errors;
only intended products files are changed by this feature.

- [ ] **Step 3: Commit the result**

```bash
git add products/docs/implementation_results/2026-07-21-product-type-overview-selection.md
git commit -m "docs(products): record type overview interaction"
```

- [ ] **Step 4: Request review and rerun final verification**

Use `superpowers:requesting-code-review` to inspect browsing/edit separation,
unsaved-change safety, list accessibility, summary counts, responsive layout,
and tests. Address verified findings, then rerun:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
git diff --check
```

Expected: the complete suite passes and the final diff is clean.
