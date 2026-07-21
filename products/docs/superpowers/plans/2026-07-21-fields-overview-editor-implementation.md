# Fields Overview Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the legacy Fields page with a browse-first overview/editor, server-provided renderer dropdown, and touch-friendly Required/Public controls.

**Architecture:** A dedicated field editor renders saved-list, overview, and edit states while the Fields page owns selection and persistence transitions. Pure utilities construct and clone field definitions and format renderer options. The schema store loads authorized renderer IDs and persists fields through canonical POST/PUT routes with revision-aware conflict responses.

**Tech Stack:** Nuxt 3/4 layer, Vue 3 Composition API, Pinia, TypeScript, H3, CouchDB persistence, Vitest, Vue Test Utils, jsdom.

## Global Constraints

- Saved fields are directly mutable documents; do not add draft, publish, version, preview, rollback, or deletion management.
- A selected saved field remains read-only until **Edit field** is clicked.
- New and edited fields remain local until the form-level Add/Save action is clicked.
- Disable list navigation, New, and every form control while a working copy is saving.
- Renderer choices combine the nine bundled IDs with trusted `runtimeConfig.products.rendererIds` values.
- Preserve an obsolete current renderer as a marked unavailable dropdown entry, but require replacement before saving.
- Keep Required and Public as accessible native checkboxes inside compact, fully clickable labels.
- Keep all changes inside `products` and record results in `products/docs/implementation_results/`.
- Use `products:forms:manage` for renderer discovery and field writes.

## File Structure

- `products/app/utils/product-field-editor.ts` — deterministic new-field construction and renderer option labels.
- `products/app/utils/product-field-workbench.ts` — selection, reactive-safe cloning, and New-action policy.
- `products/app/components/builder/ProductFieldEditor.vue` — field list, summary, form controls, actions, and responsive styling.
- `products/app/pages/admin/products/fields.vue` — page orchestration and state transitions.
- `products/app/stores/product-schema.ts` — renderer loading and field save mutation.
- `products/server/utils/product-renderer-options.ts` — deterministic bundled/custom renderer merging.
- `products/server/utils/product-field-errors.ts` — actionable field mutation conflict normalization.
- `products/server/api/admin/products/renderers/index.get.ts` — authorized renderer-option endpoint.
- `products/server/api/admin/products/fields/[id].put.ts` — revision-aware saved-field update endpoint.
- `products/server/services/schema-admin-service.ts` — explicit field revision validation.
- `products/tests/product-field-workbench.spec.ts` — pure field and renderer-option policy tests.
- `products/tests/product-field-editor-component.spec.ts` — editor interaction, renderer, and boolean-control tests.
- `products/tests/product-renderer-options.spec.ts` — server renderer merge policy.
- `products/tests/product-field-errors.spec.ts` — HTTP conflict normalization.
- `products/tests/product-schema-store.spec.ts` — renderer loading and field mutation tests.
- `products/tests/product-form-routes.spec.ts` — route export and capability contract.
- `products/docs/implementation_results/2026-07-21-fields-overview-editor.md` — completed behavior and evidence.

---

### Task 1: Define Field Draft, Selection, and Renderer Presentation Policies

**Files:**
- Create: `products/app/utils/product-field-editor.ts`
- Create: `products/app/utils/product-field-workbench.ts`
- Create: `products/tests/product-field-workbench.spec.ts`

**Interfaces:**
- Produces: `createProductFieldDraft(sequence: number): ProductFieldDefinitionDocument`.
- Produces: `productRendererOptions(rendererIds, currentId?): ProductRendererOption[]`.
- Produces: `chooseProductFieldId(fields, preferredId?): string | null`.
- Produces: `cloneProductFieldForEditing(field): ProductFieldDefinitionDocument`.
- Produces: `canStartNewProductField(draft, saving): boolean`.

- [ ] **Step 1: Write failing policy tests**

```ts
import { describe, expect, it } from "vitest";
import { reactive } from "vue";
import {
  createProductFieldDraft,
  productRendererOptions,
} from "../app/utils/product-field-editor";
import {
  canStartNewProductField,
  chooseProductFieldId,
  cloneProductFieldForEditing,
} from "../app/utils/product-field-workbench";

const saved = (sequence: number) => ({
  ...createProductFieldDraft(sequence),
  _rev: `${sequence}-field`,
});

describe("product field workbench", () => {
  it("creates deterministic new field definitions", () => {
    expect(createProductFieldDraft(3)).toMatchObject({
      _id: "product_field_definition:field-3",
      id: "field-3",
      key: "field_3",
      label: "Field 3",
      rendererId: "core:text",
      valueType: "string",
      cardinality: "one",
      scope: "product",
      required: false,
      public: true,
      status: "active",
    });
  });

  it("chooses the preferred field or first saved field", () => {
    expect(chooseProductFieldId([saved(1), saved(2)])).toBe("field-1");
    expect(chooseProductFieldId([saved(1), saved(2)], "field-2"))
      .toBe("field-2");
    expect(chooseProductFieldId([saved(1)], "missing")).toBe("field-1");
    expect(chooseProductFieldId([])).toBeNull();
  });

  it("clones a reactive saved field without sharing mutations", () => {
    const source = reactive(saved(1));
    const draft = cloneProductFieldForEditing(source);
    draft.label = "Edited";
    expect(draft).not.toBe(source);
    expect(source.label).toBe("Field 1");
  });

  it("blocks New while editing or saving", () => {
    expect(canStartNewProductField(null, false)).toBe(true);
    expect(canStartNewProductField(saved(1), false)).toBe(false);
    expect(canStartNewProductField(null, true)).toBe(false);
    expect(canStartNewProductField(saved(1), true)).toBe(false);
  });

  it("formats bundled, custom, and obsolete renderer options", () => {
    expect(productRendererOptions(
      ["core:text", "shop:dimension-grid"],
      "legacy:missing-renderer",
    )).toEqual([
      { id: "core:text", label: "Text", available: true },
      { id: "shop:dimension-grid", label: "Dimension grid", available: true },
      { id: "legacy:missing-renderer", label: "Missing renderer", available: false },
    ]);
  });
});
```

- [ ] **Step 2: Run the policy test and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/product-field-workbench.spec.ts`

Expected: FAIL because both field utility modules are missing.

- [ ] **Step 3: Implement deterministic field construction and renderer labels**

```ts
// products/app/utils/product-field-editor.ts
import type { ProductFieldDefinitionDocument } from "../types/schema";

export interface ProductRendererOption {
  id: string;
  label: string;
  available: boolean;
}

const bundledLabels: Record<string, string> = {
  "core:text": "Text",
  "core:textarea": "Textarea",
  "core:number": "Number",
  "core:boolean": "Boolean",
  "core:select": "Select",
  "core:multiselect": "Multi-select",
  "core:money": "Money",
  "core:image": "Image",
  "core:sku": "SKU",
};

const labelFromId = (id: string): string => {
  const name = id.split(":").at(-1) ?? id;
  const words = name.replace(/[-_]+/g, " ").trim();
  return words ? `${words[0]!.toUpperCase()}${words.slice(1)}` : id;
};

export const productRendererOptions = (
  rendererIds: string[],
  currentId?: string,
): ProductRendererOption[] => {
  const options = Array.from(new Set(rendererIds)).map((id) => ({
    id,
    label: bundledLabels[id] ?? labelFromId(id),
    available: true,
  }));
  if (currentId && !rendererIds.includes(currentId)) {
    options.push({
      id: currentId,
      label: bundledLabels[currentId] ?? labelFromId(currentId),
      available: false,
    });
  }
  return options;
};

export const createProductFieldDraft = (
  sequence: number,
): ProductFieldDefinitionDocument => {
  const id = `field-${sequence}`;
  return {
    _id: `product_field_definition:${id}`,
    type: "product_field_definition",
    id,
    key: `field_${sequence}`,
    label: `Field ${sequence}`,
    description: "",
    helpText: "",
    rendererId: "core:text",
    valueType: "string",
    cardinality: "one",
    scope: "product",
    options: [],
    required: false,
    public: true,
    status: "active",
    createdAt: "",
    updatedAt: "",
  };
};
```

```ts
// products/app/utils/product-field-workbench.ts
import { toRaw } from "vue";
import type { ProductFieldDefinitionDocument } from "../types/schema";

export const chooseProductFieldId = (
  fields: ProductFieldDefinitionDocument[],
  preferredId?: string | null,
): string | null => {
  if (preferredId && fields.some((field) => field.id === preferredId)) {
    return preferredId;
  }
  return fields[0]?.id ?? null;
};

export const cloneProductFieldForEditing = (
  field: ProductFieldDefinitionDocument,
): ProductFieldDefinitionDocument => structuredClone(toRaw(field));

export const canStartNewProductField = (
  draft: ProductFieldDefinitionDocument | null,
  saving: boolean,
): boolean => !draft && !saving;
```

- [ ] **Step 4: Run the focused test and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/product-field-workbench.spec.ts`

Expected: 1 file and 5 tests pass.

- [ ] **Step 5: Commit the field policies**

```bash
git add products/app/utils/product-field-editor.ts products/app/utils/product-field-workbench.ts products/tests/product-field-workbench.spec.ts
git commit -m "test(products): define field workbench policy"
```

---

### Task 2: Expose Available Renderers and Revision-Aware Field Updates

**Files:**
- Create: `products/server/utils/product-renderer-options.ts`
- Create: `products/server/utils/product-field-errors.ts`
- Create: `products/server/api/admin/products/renderers/index.get.ts`
- Create: `products/server/api/admin/products/fields/[id].put.ts`
- Modify: `products/server/services/schema-admin-service.ts`
- Create: `products/tests/product-renderer-options.spec.ts`
- Create: `products/tests/product-field-errors.spec.ts`
- Modify: `products/tests/schema-admin-service.spec.ts`
- Modify: `products/tests/product-form-routes.spec.ts`

**Interfaces:**
- Produces: `availableProductRendererIds(configuredIds: string[]): string[]`.
- Produces: `normalizeProductFieldSaveError(cause: unknown): unknown`.
- Produces: authenticated renderer GET and field PUT route handlers.
- Changes: `saveFieldDefinition` rejects stale `_rev` values with `PRODUCT_FIELD_DEFINITION_CONFLICT`.

- [ ] **Step 1: Write failing renderer merge tests**

```ts
import { describe, expect, it } from "vitest";
import { availableProductRendererIds } from "../server/utils/product-renderer-options";

describe("available product renderers", () => {
  it("keeps bundled order and appends sorted unique custom IDs", () => {
    const ids = availableProductRendererIds([
      "shop:zeta", "core:text", "shop:alpha", "shop:zeta",
    ]);
    expect(ids.slice(0, 2)).toEqual(["core:text", "core:textarea"]);
    expect(ids.slice(-2)).toEqual(["shop:alpha", "shop:zeta"]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
```

- [ ] **Step 2: Run renderer tests and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/product-renderer-options.spec.ts`

Expected: FAIL because `product-renderer-options.ts` is missing.

- [ ] **Step 3: Implement deterministic renderer merging**

```ts
import { bundledProductRendererIds } from "#products/app/utils/renderer-ids";

export const availableProductRendererIds = (
  configuredIds: string[],
): string[] => {
  const bundled = [...bundledProductRendererIds];
  const bundledSet = new Set<string>(bundled);
  const custom = Array.from(new Set(configuredIds))
    .filter((id) => id.trim() && !bundledSet.has(id))
    .sort();
  return [...bundled, ...custom];
};
```

- [ ] **Step 4: Run renderer tests and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/product-renderer-options.spec.ts`

Expected: 1 test passes.

- [ ] **Step 5: Add failing service revision and error normalization tests**

Add to `schema-admin-service.spec.ts`:

```ts
it("rejects field updates with a stale revision", async () => {
  const { persistence } = createPersistence();
  const service = createSchemaAdminService(persistence, () => now);
  const field = await service.saveFieldDefinition({
    id: "field-color",
    key: "color",
    label: "Color",
    description: "",
    helpText: "",
    rendererId: "core:select",
    valueType: "string",
    cardinality: "one",
    scope: "both",
    options: [{ label: "Red", value: "red" }],
    required: false,
    public: true,
    status: "active",
  });
  await expect(service.saveFieldDefinition({
    ...field,
    _rev: "stale",
    label: "Stale edit",
  })).rejects.toThrow("PRODUCT_FIELD_DEFINITION_CONFLICT: field-color");
});
```

Create `product-field-errors.spec.ts`:

```ts
import { describe, expect, it } from "vitest";
import { normalizeProductFieldSaveError } from "../server/utils/product-field-errors";

describe("product field save errors", () => {
  it("maps stale saves to an actionable HTTP conflict", () => {
    expect(normalizeProductFieldSaveError(
      new Error("PRODUCT_FIELD_DEFINITION_CONFLICT: field-color"),
    )).toMatchObject({
      statusCode: 409,
      statusMessage: "This field changed; reload it before saving",
    });
  });
});
```

- [ ] **Step 6: Run service and error tests and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/schema-admin-service.spec.ts products/tests/product-field-errors.spec.ts`

Expected: stale service update resolves and the error utility module is missing.

- [ ] **Step 7: Implement field revision validation and error mapping**

Refactor the internal `save()` helper's optional conflict prefix so both fields
and fragments can opt into matching revisions:

```ts
const save = async <T extends SchemaAdminDocument>(
  documentType: T["type"],
  input: SaveInput<T>,
  conflictPrefix?: string,
): Promise<T> => {
  assertSchemaAdminInput(documentType, input as Record<string, unknown>);
  const documentId = `${documentType}:${input.id}`;
  const existing = await persistence.get(documentId);
  if (conflictPrefix && existing && input._rev !== existing._rev) {
    throw new Error(`${conflictPrefix}: ${input.id}`);
  }
  const timestamp = now();
  const document = {
    ...input,
    _id: documentId,
    type: documentType,
    createdAt:
      existing?.createdAt ??
      (typeof input.createdAt === "string" && input.createdAt
        ? input.createdAt
        : timestamp),
    updatedAt: timestamp,
  } as T;
  const result = await persistence.put(document);
  return {
    ...document,
    ...(result.rev ? { _rev: result.rev } : {}),
  };
};

const saveFieldDefinition = (input: SaveInput<ProductFieldDefinitionDocument>) =>
  save("product_field_definition", input, "PRODUCT_FIELD_DEFINITION_CONFLICT");

const saveFragment = (input: SaveInput<ProductFormFragmentDocument>) =>
  save("product_form_fragment", input, "PRODUCT_FORM_FRAGMENT_CONFLICT");
```

Implement `normalizeProductFieldSaveError` with `createError({ statusCode: 409,
statusMessage: "This field changed; reload it before saving" })` for the stable
conflict prefix and preserve unexpected causes.

- [ ] **Step 8: Run service and error tests and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/schema-admin-service.spec.ts products/tests/product-field-errors.spec.ts`

Expected: both files pass.

- [ ] **Step 9: Add failing route export and capability expectations**

Add renderer GET and field PUT modules to `routeModules`, and add their source
paths to the `products:forms:manage` source list in `product-form-routes.spec.ts`.

- [ ] **Step 10: Run route tests and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/product-form-routes.spec.ts`

Expected: FAIL because both route modules are missing.

- [ ] **Step 11: Implement renderer GET and field PUT handlers**

```ts
// renderers/index.get.ts
import { defineEventHandler } from "h3";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { availableProductRendererIds } from "#products/server/utils/product-renderer-options";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const configured = (useRuntimeConfig().products?.rendererIds as string[] | undefined) ?? [];
  return { data: availableProductRendererIds(configured), issues: [] };
});
```

```ts
// fields/[id].put.ts
import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { normalizeProductFieldSaveError } from "#products/server/utils/product-field-errors";

type SaveFieldInput = Parameters<
  ReturnType<typeof createRuntimeSchemaAdminService>["saveFieldDefinition"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Field ID required" });
  const body = await readBody<SaveFieldInput>(event);
  try {
    const data = await createRuntimeSchemaAdminService()
      .saveFieldDefinition({ ...body, id });
    return { data, issues: [] };
  } catch (cause) {
    throw normalizeProductFieldSaveError(cause);
  }
});
```

- [ ] **Step 12: Run all backend-focused tests and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/product-renderer-options.spec.ts products/tests/product-field-errors.spec.ts products/tests/schema-admin-service.spec.ts products/tests/product-form-routes.spec.ts`

Expected: all four files pass.

- [ ] **Step 13: Commit the renderer and field APIs**

```bash
git add products/server products/tests/product-renderer-options.spec.ts products/tests/product-field-errors.spec.ts products/tests/schema-admin-service.spec.ts products/tests/product-form-routes.spec.ts
git commit -m "feat(products): expose renderer options for fields"
```

---

### Task 3: Build the Browse-First Product Field Editor

**Files:**
- Create: `products/app/components/builder/ProductFieldEditor.vue`
- Create: `products/tests/product-field-editor-component.spec.ts`

**Interfaces:**
- Consumes: `modelValue`, `selectedField`, `savedFields`, `rendererIds`, `saving`, and `error` props.
- Emits: `update:modelValue`, `select`, `edit`, `cancel`, and `save`.
- Consumes: `productRendererOptions` from Task 1.

- [ ] **Step 1: Write failing component behavior tests**

Create fixtures for one public/required saved field and one private/optional
field. Mount with `ProductFieldEditor` and assert:

```ts
expect(wrapper.find('select[data-testid="saved-fields"]').exists()).toBe(false);
expect(wrapper.findAll('[data-testid="saved-field-item"]')).toHaveLength(2);
expect(wrapper.get('[data-testid="field-summary"]').text()).toContain("Color");
expect(wrapper.get('[data-testid="summary-renderer"]').text()).toContain("Select");
expect(wrapper.get('[data-testid="summary-required"]').text()).toContain("Yes");
expect(wrapper.get('[data-testid="summary-public"]').text()).toContain("Yes");
```

Click `edit-field` and assert only `edit` is emitted. Mount a new draft and
assert `Add field`; mount a saved working copy and assert `Save field` and
Cancel. Verify the renderer is a select containing bundled and custom IDs.
Mount with an obsolete current renderer and assert its option text contains
“Unavailable” and Save is disabled. Assert `required-option` and `public-option`
are label elements containing their checkbox and adjacent text. Mount with
`saving: true` and assert all inputs/selects/textareas and action controls are
disabled.

- [ ] **Step 2: Run component tests and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/product-field-editor-component.spec.ts`

Expected: FAIL because `ProductFieldEditor.vue` is missing.

- [ ] **Step 3: Implement the editor component contract**

```ts
const props = withDefaults(defineProps<{
  modelValue: ProductFieldDefinitionDocument | null;
  selectedField: ProductFieldDefinitionDocument | null;
  savedFields: ProductFieldDefinitionDocument[];
  rendererIds: string[];
  saving?: boolean;
  error?: string;
}>(), { saving: false, error: "" });

const emit = defineEmits<{
  (event: "update:modelValue", value: ProductFieldDefinitionDocument): void;
  (event: "select", id: string): void;
  (event: "edit"): void;
  (event: "cancel"): void;
  (event: "save"): void;
}>();
```

Use a computed `rendererOptions` from `productRendererOptions(rendererIds,
modelValue?.rendererId ?? selectedField?.rendererId)` and a computed
`rendererAvailable`. Update fields by emitting object copies rather than
mutating props.

Render:

- a two-column `.field-workbench` matching the Type/Fragment editorial styling;
- saved list buttons with `saved-field-item`, `aria-current`, and edit lock;
- a read-only `field-summary` with renderer/value/scope/cardinality/status and
  Required/Public facts;
- an `edit-field` overview action;
- editing controls for all existing page fields plus status;
- renderer `<select data-testid="field-renderer">` with readable labels and IDs;
- unavailable option text formatted as `Label — id (Unavailable)`;
- boolean `<label data-testid="required-option">` and `public-option` rows,
  each wrapping its native checkbox and compact title/description block;
- form-local `save-field` and `cancel-editing` actions;
- empty state and inline error.

Use a two-column boolean grid above 600px and one column below 600px. Give each
option row a minimum 44px touch target, visible `:focus-within` outline, and a
small gap between checkbox and copy.

- [ ] **Step 4: Run component tests and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/product-field-editor-component.spec.ts`

Expected: all component tests pass without Vue warnings.

- [ ] **Step 5: Commit the editor component**

```bash
git add products/app/components/builder/ProductFieldEditor.vue products/tests/product-field-editor-component.spec.ts
git commit -m "feat(products): add fields overview editor"
```

---

### Task 4: Wire Renderer Loading, Field Saves, and Page State

**Files:**
- Modify: `products/app/stores/product-schema.ts`
- Rewrite: `products/app/pages/admin/products/fields.vue`
- Modify: `products/tests/product-schema-store.spec.ts`
- Modify: `products/tests/product-field-workbench.spec.ts`

**Interfaces:**
- Consumes: utilities from Task 1 and `ProductFieldEditor` from Task 3.
- Produces: `rendererIds` store state and `saveField(field)` action.

- [ ] **Step 1: Write failing renderer-load and field-save store tests**

Extend the existing Pinia-mocked store tests. Stub `$fetch` for `loadWorkspace`
and assert `/api/admin/products/renderers` is requested and its returned IDs are
assigned to `store.rendererIds`. Add POST and PUT assertions:

```ts
expect(await store.saveField(newField)).toEqual(createdField);
expect(fetch).toHaveBeenCalledWith(
  "/api/admin/products/fields",
  expect.objectContaining({ method: "POST" }),
);

expect(await store.saveField(savedField)).toEqual(updatedField);
expect(fetch).toHaveBeenCalledWith(
  `/api/admin/products/fields/${savedField.id}`,
  expect.objectContaining({ method: "PUT" }),
);
```

Also reject one request and assert `store.saving` returns to false without
replacing `store.fields`.

- [ ] **Step 2: Run store tests and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/product-schema-store.spec.ts`

Expected: FAIL because `rendererIds` and `saveField` do not exist.

- [ ] **Step 3: Add renderer state/loading and field persistence**

Add `rendererIds: [] as string[]` to state. Load it as a fourth parallel request
inside `loadWorkspace`:

```ts
const [fields, fragments, rendererIds, productTypes] = await Promise.all([
  $fetch<ApiEnvelope<ProductFieldDefinitionDocument[]>>("/api/admin/products/fields"),
  $fetch<ApiEnvelope<ProductFormFragmentDocument[]>>("/api/admin/products/fragments"),
  $fetch<ApiEnvelope<string[]>>("/api/admin/products/renderers"),
  this.loadProductTypes(),
]);
this.fields = fields.data;
this.fragments = fragments.data;
this.rendererIds = rendererIds.data;
this.productTypes = productTypes;
```

Implement `saveField` with the same immutable collection update and `try/finally`
mutation flag used by `saveFragment`, selecting POST without `_rev` and PUT with
`_rev`.

- [ ] **Step 4: Run store tests and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/product-schema-store.spec.ts`

Expected: all store tests pass.

- [ ] **Step 5: Extend the New guard regression test**

Assert `canStartNewProductField` remains false for both draft+saving and
no-draft+saving combinations. Run the workbench test and confirm it stays green.

- [ ] **Step 6: Rewrite the Fields page as an orchestrator**

Use explicit Vue imports and refs `draft`, `selectedFieldId`, and `error`.
Compute `selectedField` and `canStartNewField`. Await `store.loadWorkspace()`
on mount and select with `chooseProductFieldId(store.fields)`.

Implement transitions:

```ts
const createField = () => {
  if (!canStartNewField.value) return;
  error.value = "";
  selectedFieldId.value = null;
  draft.value = createProductFieldDraft(nextSequence());
};

const selectField = (id: string) => {
  if (draft.value) return;
  error.value = "";
  selectedFieldId.value = chooseProductFieldId(store.fields, id);
};

const editField = () => {
  if (!selectedField.value) return;
  error.value = "";
  draft.value = cloneProductFieldForEditing(selectedField.value);
};

const cancelEditing = () => {
  error.value = "";
  draft.value = null;
  selectedFieldId.value = chooseProductFieldId(
    store.fields,
    selectedFieldId.value,
  );
};
```

Save through `store.saveField`, retain the draft on failure, select the returned
ID on success, and clear the draft. The masthead contains only guarded **New
field**. Pass store fields/renderer IDs and page events to `ProductFieldEditor`.

- [ ] **Step 7: Run all focused field tests**

Run: `bunx vitest --config vitest.config.ts products/tests/product-field-workbench.spec.ts products/tests/product-field-editor-component.spec.ts products/tests/product-renderer-options.spec.ts products/tests/product-field-errors.spec.ts products/tests/product-schema-store.spec.ts products/tests/product-form-routes.spec.ts products/tests/schema-admin-service.spec.ts`

Expected: all seven files pass.

- [ ] **Step 8: Commit the page integration**

```bash
git add products/app/stores/product-schema.ts products/app/pages/admin/products/fields.vue products/tests/product-schema-store.spec.ts products/tests/product-field-workbench.spec.ts
git commit -m "feat(products): integrate fields browse and edit workflow"
```

---

### Task 5: Verify the Fields Admin Workflow and Persist Results

**Files:**
- Create: `products/docs/implementation_results/2026-07-21-fields-overview-editor.md`
- Modify when verification requires a fix: only files already named by this plan.

**Interfaces:**
- Consumes: completed field workflow from Tasks 1–4.
- Produces: reproducible verification evidence and task documentation.

- [ ] **Step 1: Run the full products and orders suite**

Run: `bunx vitest --config vitest.config.ts products/tests orders/tests`

Expected: every test passes, including the composed consumer production build.

- [ ] **Step 2: Run repository checks**

Run: `git diff --check`

Expected: no output and exit code 0.

- [ ] **Step 3: Verify the authenticated Fields page in a browser**

Open `/admin/products/fields` in the current consumer and verify:

1. the first field is selected automatically when fields exist;
2. list selection changes the read-only summary without opening edit mode;
3. Edit opens populated controls and does not mutate the saved list value;
4. New/list controls lock while editing and every control locks while saving;
5. renderer is a dropdown containing all bundled IDs and configured custom IDs;
6. an obsolete renderer remains visible and marked unavailable;
7. Save is form-local and unavailable until an obsolete renderer is replaced;
8. Required/Public rows keep checkbox and copy adjacent and their full surfaces click;
9. desktop and mobile-width layouts remain readable without horizontal overflow;
10. save and cancel return to the expected overview;
11. no console or page errors occur.

Use temporary QA field data only when needed and remove or restore it after
verification.

- [ ] **Step 4: Write the implementation result**

Record state transitions, renderer endpoint behavior, revision safety, boolean
control markup, responsive behavior, focused/full test counts, browser evidence,
and temporary-data cleanup. Do not record a check as passing without observing
its output.

- [ ] **Step 5: Re-run final verification after documentation**

Run: `bunx vitest --config vitest.config.ts products/tests orders/tests && git diff --check`

Expected: all tests pass and the diff check is clean.

- [ ] **Step 6: Commit verified results**

```bash
git add products/docs/implementation_results/2026-07-21-fields-overview-editor.md
git commit -m "docs(products): record fields overview editor"
```
