# Form Fragment Overview and Editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Form Fragments the same browse-first overview, explicit editing, protected unsaved state, direct save, and guarded delete workflow as Product Types.

**Architecture:** A dedicated fragment editor renders list, overview, and editing states while the fragments page owns selection and persistence transitions. Pure utilities create and clone working copies. The product schema store calls canonical fragment POST/PUT/DELETE routes, and the schema admin service rejects deletion whenever a Product Type references the fragment.

**Tech Stack:** Nuxt 3/4 layer, Vue 3 Composition API, Pinia, TypeScript, H3, CouchDB persistence, Vitest, Vue Test Utils, jsdom.

## Global Constraints

- Saved fragments are directly mutable documents; do not add draft, publish, version, preview, or rollback management.
- A selected saved fragment remains read-only until **Edit fragment** is clicked.
- New and edited fragments remain unsaved locally until the form-level Add/Save action is clicked.
- Disable fragment navigation and **New fragment** while a working copy or mutation is active.
- A referenced fragment cannot be deleted; deletion never cascades or rewrites Product Types.
- Existing fragment slugs remain stable when names change; new fragment slugs follow the name until manually customized.
- Keep all changes inside `products` and record the result in `products/docs/implementation_results/`.
- Use `products:forms:manage` for every fragment mutation route.

## File Structure

- `products/app/utils/product-form-fragment-editor.ts` — new-fragment construction and slug normalization.
- `products/app/utils/product-form-fragment-workbench.ts` — saved selection, reactive-safe cloning, and new-action guard.
- `products/app/components/builder/ProductFormFragmentEditor.vue` — fragment list, overview, edit form, actions, and form builder.
- `products/app/pages/admin/products/fragments.vue` — page orchestration and state transitions.
- `products/app/stores/product-schema.ts` — fragment save/delete mutations and local collection updates.
- `products/server/services/schema-admin-service.ts` — authoritative referenced-fragment deletion guard.
- `products/server/api/admin/products/fragments/[id].put.ts` — revision-aware saved-fragment updates.
- `products/server/api/admin/products/fragments/[id].delete.ts` — guarded fragment deletion route.
- `products/tests/product-form-fragment-workbench.spec.ts` — pure state policy tests.
- `products/tests/product-form-fragment-editor-component.spec.ts` — component interaction and summary tests.
- `products/tests/product-schema-store.spec.ts` — fragment mutation request and collection-transition tests.
- `products/tests/schema-admin-service.spec.ts` — service deletion safety tests.
- `products/tests/product-form-routes.spec.ts` — route export and capability contract.
- `products/docs/implementation_results/2026-07-21-form-fragment-overview-editing.md` — completed behavior and verification evidence.

---

### Task 1: Define Fragment Draft and Workbench Policies

**Files:**
- Create: `products/app/utils/product-form-fragment-editor.ts`
- Create: `products/app/utils/product-form-fragment-workbench.ts`
- Create: `products/tests/product-form-fragment-workbench.spec.ts`

**Interfaces:**
- Produces: `slugifyProductFormFragmentName(value: string): string`.
- Produces: `createProductFormFragmentDraft(sequence: number): ProductFormFragmentDocument`.
- Produces: `chooseProductFormFragmentId(fragments, preferredId?): string | null`.
- Produces: `cloneProductFormFragmentForEditing(fragment): ProductFormFragmentDocument`.
- Produces: `canStartNewProductFormFragment(draft, saving, deleting): boolean`.

- [ ] **Step 1: Write the failing workbench tests**

```ts
import { describe, expect, it } from "vitest";
import { reactive } from "vue";
import { createProductFormFragmentDraft } from "../app/utils/product-form-fragment-editor";
import {
  canStartNewProductFormFragment,
  chooseProductFormFragmentId,
  cloneProductFormFragmentForEditing,
} from "../app/utils/product-form-fragment-workbench";

const saved = (sequence: number) => ({
  ...createProductFormFragmentDraft(sequence),
  _rev: `${sequence}-fragment`,
});

describe("product form fragment workbench", () => {
  it("chooses the preferred fragment or the first saved fragment", () => {
    expect(chooseProductFormFragmentId([saved(1), saved(2)])).toBe("fragment-1");
    expect(chooseProductFormFragmentId([saved(1), saved(2)], "fragment-2"))
      .toBe("fragment-2");
    expect(chooseProductFormFragmentId([saved(1)], "missing")).toBe("fragment-1");
    expect(chooseProductFormFragmentId([])).toBeNull();
  });

  it("clones a reactive fragment into an isolated editing copy", () => {
    const source = reactive(saved(1));
    const draft = cloneProductFormFragmentForEditing(source);
    draft.name = "Edited";
    expect(draft).not.toBe(source);
    expect(source.name).toBe("Fragment 1");
  });

  it("blocks New while a draft or mutation is active", () => {
    expect(canStartNewProductFormFragment(null, false, false)).toBe(true);
    expect(canStartNewProductFormFragment(saved(1), false, false)).toBe(false);
    expect(canStartNewProductFormFragment(null, true, false)).toBe(false);
    expect(canStartNewProductFormFragment(null, false, true)).toBe(false);
  });

  it("creates deterministic new fragments with normalized slugs", () => {
    expect(createProductFormFragmentDraft(3)).toMatchObject({
      _id: "product_form_fragment:fragment-3",
      id: "fragment-3",
      name: "Fragment 3",
      slug: "fragment-3",
      status: "active",
      layout: { categories: [] },
    });
  });
});
```

- [ ] **Step 2: Run the test and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/product-form-fragment-workbench.spec.ts`

Expected: FAIL because both fragment utility modules are missing.

- [ ] **Step 3: Implement the two focused utilities**

```ts
// products/app/utils/product-form-fragment-editor.ts
import type { ProductFormFragmentDocument } from "../types/schema";

export const slugifyProductFormFragmentName = (value: string): string =>
  value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export const createProductFormFragmentDraft = (
  sequence: number,
): ProductFormFragmentDocument => {
  const id = `fragment-${sequence}`;
  const name = `Fragment ${sequence}`;
  return {
    _id: `product_form_fragment:${id}`,
    type: "product_form_fragment",
    id,
    name,
    slug: slugifyProductFormFragmentName(name),
    status: "active",
    layout: { categories: [] },
    createdAt: "",
    updatedAt: "",
  };
};
```

```ts
// products/app/utils/product-form-fragment-workbench.ts
import { toRaw } from "vue";
import type { ProductFormFragmentDocument } from "../types/schema";

export const chooseProductFormFragmentId = (
  fragments: ProductFormFragmentDocument[],
  preferredId?: string | null,
): string | null => {
  if (preferredId && fragments.some((fragment) => fragment.id === preferredId)) {
    return preferredId;
  }
  return fragments[0]?.id ?? null;
};

export const cloneProductFormFragmentForEditing = (
  fragment: ProductFormFragmentDocument,
): ProductFormFragmentDocument => structuredClone(toRaw(fragment));

export const canStartNewProductFormFragment = (
  draft: ProductFormFragmentDocument | null,
  saving: boolean,
  deleting: boolean,
): boolean => !draft && !saving && !deleting;
```

- [ ] **Step 4: Run the focused test and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/product-form-fragment-workbench.spec.ts`

Expected: 1 file and 4 tests pass.

- [ ] **Step 5: Commit the policy layer**

```bash
git add products/app/utils/product-form-fragment-editor.ts products/app/utils/product-form-fragment-workbench.ts products/tests/product-form-fragment-workbench.spec.ts
git commit -m "test(products): define fragment workbench policy"
```

---

### Task 2: Add Authoritative Fragment Update and Delete APIs

**Files:**
- Modify: `products/server/services/schema-admin-service.ts`
- Create: `products/server/api/admin/products/fragments/[id].put.ts`
- Create: `products/server/api/admin/products/fragments/[id].delete.ts`
- Modify: `products/tests/schema-admin-service.spec.ts`
- Modify: `products/tests/product-form-routes.spec.ts`

**Interfaces:**
- Consumes: existing `SchemaAdminPersistence.list/get/remove` methods.
- Produces: `deleteFragment(id: string, expectedRevision: string): Promise<void>`.
- Produces: canonical `PUT` and `DELETE /api/admin/products/fragments/:id` handlers.

- [ ] **Step 1: Add failing service deletion tests**

```ts
it("blocks deleting a fragment referenced by a product type", async () => {
  const { persistence } = createPersistence();
  const service = createSchemaAdminService(persistence, () => now);
  const fragment = await service.saveFragment({
    id: "core", name: "Core", slug: "core", status: "active",
    layout: { categories: [] },
  });
  await service.saveProductType({
    id: "standard", name: "Standard", slug: "standard",
    commerceMode: "simple", fragmentIds: ["core"],
    localLayout: { categories: [] }, resolvedLayout: { categories: [] },
    definitions: {},
  });

  await expect(service.deleteFragment("core", fragment._rev!))
    .rejects.toThrow("PRODUCT_FORM_FRAGMENT_IN_USE: core");
});

it("deletes an unreferenced fragment with its expected revision", async () => {
  const { persistence, removed } = createPersistence();
  const service = createSchemaAdminService(persistence, () => now);
  const fragment = await service.saveFragment({
    id: "core", name: "Core", slug: "core", status: "active",
    layout: { categories: [] },
  });

  await service.deleteFragment("core", fragment._rev!);
  expect(removed).toContainEqual({
    id: "product_form_fragment:core",
    revision: "1-created",
  });
});
```

- [ ] **Step 2: Run the service tests and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/schema-admin-service.spec.ts`

Expected: FAIL with `service.deleteFragment is not a function`.

- [ ] **Step 3: Implement the service guard**

Add to `createSchemaAdminService` before its return value:

```ts
const deleteFragment = async (
  id: string,
  expectedRevision: string,
): Promise<void> => {
  const document = await persistence.get(`product_form_fragment:${id}`);
  if (!document || document.type !== "product_form_fragment") {
    throw new Error(`PRODUCT_FORM_FRAGMENT_NOT_FOUND: ${id}`);
  }
  if (document._rev !== expectedRevision) {
    throw new Error(`PRODUCT_FORM_FRAGMENT_CONFLICT: ${id}`);
  }
  const referencingTypes = (await persistence.list("product_type"))
    .filter(isProductType)
    .filter((type) => type.fragmentIds.includes(id));
  if (referencingTypes.length) {
    throw new Error(`PRODUCT_FORM_FRAGMENT_IN_USE: ${id}`);
  }
  await persistence.remove(document._id, expectedRevision);
};
```

Expose `deleteFragment` from the returned service object.

- [ ] **Step 4: Run the service tests and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/schema-admin-service.spec.ts`

Expected: all schema admin service tests pass.

- [ ] **Step 5: Add failing route contract expectations**

Add these imports to `routeModules`:

```ts
() => import("../server/api/admin/products/fragments/[id].put"),
() => import("../server/api/admin/products/fragments/[id].delete"),
```

Add both filenames to the form-capability source list:

```ts
"fragments/[id].put.ts",
"fragments/[id].delete.ts",
```

- [ ] **Step 6: Run route tests and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/product-form-routes.spec.ts`

Expected: FAIL because the route modules do not exist.

- [ ] **Step 7: Implement revision-aware PUT and DELETE handlers**

```ts
// fragments/[id].put.ts
import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

type SaveFragmentInput = Parameters<
  ReturnType<typeof createRuntimeSchemaAdminService>["saveFragment"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Fragment ID required" });
  const body = await readBody<SaveFragmentInput>(event);
  const data = await createRuntimeSchemaAdminService().saveFragment({ ...body, id });
  return { data, issues: [] };
});
```

```ts
// fragments/[id].delete.ts
import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

interface DeleteFragmentBody { revision?: string }

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const id = getRouterParam(event, "id");
  const body = await readBody<DeleteFragmentBody>(event);
  if (!id || !body.revision) {
    throw createError({ statusCode: 400, statusMessage: "Fragment ID and revision required" });
  }
  await createRuntimeSchemaAdminService().deleteFragment(id, body.revision);
  return { data: { id }, issues: [] };
});
```

- [ ] **Step 8: Run both backend test files and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/schema-admin-service.spec.ts products/tests/product-form-routes.spec.ts`

Expected: both files pass.

- [ ] **Step 9: Commit the guarded API**

```bash
git add products/server/services/schema-admin-service.ts products/server/api/admin/products/fragments products/tests/schema-admin-service.spec.ts products/tests/product-form-routes.spec.ts
git commit -m "feat(products): guard form fragment deletion"
```

---

### Task 3: Build the Browse-First Fragment Editor

**Files:**
- Create: `products/app/components/builder/ProductFormFragmentEditor.vue`
- Create: `products/tests/product-form-fragment-editor-component.spec.ts`

**Interfaces:**
- Consumes: `modelValue`, `selectedFragment`, `savedFragments`, `fields`, `productTypes`, `saving`, `deleting`, and `error` props.
- Emits: `update:modelValue`, `select`, `edit`, `cancel`, `save`, and `delete`.
- Consumes: `slugifyProductFormFragmentName` from Task 1.

- [ ] **Step 1: Write failing component behavior tests**

Create fixtures containing one fragment with one category, two sections, and
three placements, plus Product Types that do and do not reference it. Assert:

```ts
expect(wrapper.find('select[data-testid="saved-fragments"]').exists()).toBe(false);
expect(wrapper.findAll('[data-testid="saved-fragment-item"]')).toHaveLength(2);
expect(wrapper.get('[data-testid="fragment-summary"]').text()).toContain("Core details");
expect(wrapper.get('[data-testid="summary-categories"]').text()).toContain("1");
expect(wrapper.get('[data-testid="summary-sections"]').text()).toContain("2");
expect(wrapper.get('[data-testid="summary-fields"]').text()).toContain("3");
expect(wrapper.get('[data-testid="summary-references"]').text()).toContain("Standard");
expect(wrapper.find("product-form-builder-stub").exists()).toBe(false);
```

Trigger `[data-testid="edit-fragment"]` and assert only the `edit` event is
emitted. Mount with a new fragment, change its name, and assert the last
`update:modelValue` event contains the normalized slug. Customize the slug,
change the name again, and assert the custom slug remains. Mount with an edited
saved fragment and assert list buttons are disabled and Save, Cancel, and Delete
actions exist.

- [ ] **Step 2: Run component tests and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/product-form-fragment-editor-component.spec.ts`

Expected: FAIL because `ProductFormFragmentEditor.vue` is missing.

- [ ] **Step 3: Implement the dedicated editor component**

The component must use this public contract:

```ts
const props = withDefaults(defineProps<{
  modelValue: ProductFormFragmentDocument | null;
  selectedFragment: ProductFormFragmentDocument | null;
  savedFragments: ProductFormFragmentDocument[];
  fields: ProductFieldDefinitionDocument[];
  productTypes: ProductTypeDocument[];
  saving?: boolean;
  deleting?: boolean;
  error?: string;
}>(), { saving: false, deleting: false, error: "" });

const emit = defineEmits<{
  (event: "update:modelValue", value: ProductFormFragmentDocument): void;
  (event: "select", id: string): void;
  (event: "edit"): void;
  (event: "cancel"): void;
  (event: "save"): void;
  (event: "delete"): void;
}>();
```

Compute summary data from `selectedFragment.layout.categories`, flattening
sections and placements, and compute references with:

```ts
const referencingTypes = computed(() => props.selectedFragment
  ? props.productTypes.filter((type) =>
      type.fragmentIds.includes(props.selectedFragment!.id))
  : []);
```

Render a two-column `.fragment-workbench` matching `ProductTypeEditor`:

- list buttons carry `data-testid="saved-fragment-item"`, `aria-current`, and
  are disabled whenever `modelValue` is non-null;
- overview carries `data-testid="fragment-summary"` and metric test IDs from
  Step 1;
- overview shows named Product Type references or “Not referenced by a product
  type”; 
- edit action carries `data-testid="edit-fragment"`;
- edit form carries name/slug/status inputs and `ProductFormBuilder` bound to
  `modelValue.layout`;
- local actions carry `save-fragment`, `cancel-editing`, and `delete-fragment`
  test IDs;
- new documents say “New unsaved fragment” and “Add fragment”; saved documents
  say “Editing saved fragment” and “Save fragment”.

Implement new-only slug following with the same `slugCustomized` identity-watch
pattern used by `ProductTypeEditor`.

- [ ] **Step 4: Run component tests and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/product-form-fragment-editor-component.spec.ts`

Expected: all component tests pass with no Vue warnings.

- [ ] **Step 5: Commit the editor component**

```bash
git add products/app/components/builder/ProductFormFragmentEditor.vue products/tests/product-form-fragment-editor-component.spec.ts
git commit -m "feat(products): add form fragment overview editor"
```

---

### Task 4: Wire Store Mutations and Page State Transitions

**Files:**
- Modify: `products/app/stores/product-schema.ts`
- Rewrite: `products/app/pages/admin/products/fragments.vue`
- Modify: `products/tests/product-form-fragment-workbench.spec.ts`
- Create: `products/tests/product-schema-store.spec.ts`

**Interfaces:**
- Consumes: workbench and draft utilities from Task 1.
- Consumes: `ProductFormFragmentEditor` from Task 3.
- Produces: `saveFragment(fragment)` and `deleteFragment(fragment)` Pinia actions.

- [ ] **Step 1: Write failing fragment store mutation tests**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useProductSchemaStore } from "../app/stores/product-schema";
import { createProductFormFragmentDraft } from "../app/utils/product-form-fragment-editor";

describe("product schema fragment mutations", () => {
  beforeEach(() => setActivePinia(createPinia()));
  afterEach(() => vi.unstubAllGlobals());

  it("updates a saved fragment through its canonical PUT route", async () => {
    const store = useProductSchemaStore();
    const fragment = { ...createProductFormFragmentDraft(1), _rev: "1-old" };
    const saved = { ...fragment, name: "Saved", _rev: "2-new" };
    store.fragments = [fragment];
    const fetch = vi.fn().mockResolvedValue({ data: saved, issues: [] });
    vi.stubGlobal("$fetch", fetch);

    expect(await store.saveFragment({ ...fragment, name: "Saved" })).toEqual(saved);
    expect(fetch).toHaveBeenCalledWith(
      "/api/admin/products/fragments/fragment-1",
      expect.objectContaining({ method: "PUT" }),
    );
    expect(store.fragments).toEqual([saved]);
  });

  it("deletes a saved fragment and removes it from the collection", async () => {
    const store = useProductSchemaStore();
    const fragment = { ...createProductFormFragmentDraft(1), _rev: "1-old" };
    store.fragments = [fragment];
    const fetch = vi.fn().mockResolvedValue({ data: { id: fragment.id }, issues: [] });
    vi.stubGlobal("$fetch", fetch);

    await store.deleteFragment(fragment);
    expect(fetch).toHaveBeenCalledWith(
      "/api/admin/products/fragments/fragment-1",
      { method: "DELETE", body: { revision: "1-old" } },
    );
    expect(store.fragments).toEqual([]);
  });
});
```

- [ ] **Step 2: Run the store tests and verify RED**

Run: `bunx vitest --config vitest.config.ts products/tests/product-schema-store.spec.ts`

Expected: FAIL because `saveFragment` and `deleteFragment` are not store actions.

- [ ] **Step 3: Add fragment mutations to the store**

```ts
async saveFragment(fragment: ProductFormFragmentDocument) {
  this.saving = true;
  try {
    const isNew = !fragment._rev;
    const response = await $fetch<ApiEnvelope<ProductFormFragmentDocument>>(
      isNew
        ? "/api/admin/products/fragments"
        : `/api/admin/products/fragments/${encodeURIComponent(fragment.id)}`,
      { method: isNew ? "POST" : "PUT", body: fragment },
    );
    const index = this.fragments.findIndex((item) => item.id === fragment.id);
    if (index >= 0) this.fragments[index] = response.data;
    else this.fragments.push(response.data);
    return response.data;
  } finally {
    this.saving = false;
  }
},

async deleteFragment(fragment: ProductFormFragmentDocument) {
  if (!fragment._rev) return;
  this.deleting = true;
  try {
    await $fetch(`/api/admin/products/fragments/${encodeURIComponent(fragment.id)}`, {
      method: "DELETE",
      body: { revision: fragment._rev },
    });
    this.fragments = this.fragments.filter((item) => item.id !== fragment.id);
  } finally {
    this.deleting = false;
  }
},
```

- [ ] **Step 4: Run the store tests and verify GREEN**

Run: `bunx vitest --config vitest.config.ts products/tests/product-schema-store.spec.ts`

Expected: 1 file and 2 tests pass.

- [ ] **Step 5: Extend the guard test for mutation overlap**

Add assertions proving all combinations with `saving` or `deleting` true return
false, even when a draft is also present. Run the focused utility test and
confirm it remains green as the regression lock used by page wiring.

- [ ] **Step 6: Rewrite the fragments page as an orchestrator**

Use refs `draft`, `selectedFragmentId`, and `error`, plus computed values
`selectedFragment` and `canStartNewFragment`. Await `store.loadWorkspace()` on
mount and then select the first fragment with `chooseProductFormFragmentId`.

Implement these transitions:

```ts
const createFragment = () => {
  if (!canStartNewFragment.value) return;
  error.value = "";
  selectedFragmentId.value = null;
  draft.value = createProductFormFragmentDraft(nextSequence());
};

const selectFragment = (id: string) => {
  if (draft.value) return;
  error.value = "";
  selectedFragmentId.value = chooseProductFormFragmentId(store.fragments, id);
};

const editFragment = () => {
  if (!selectedFragment.value) return;
  error.value = "";
  draft.value = cloneProductFormFragmentForEditing(selectedFragment.value);
};

const cancelEditing = () => {
  error.value = "";
  draft.value = null;
  selectedFragmentId.value = chooseProductFormFragmentId(
    store.fragments,
    selectedFragmentId.value,
  );
};
```

Save through `store.saveFragment`, select the returned ID, and clear the draft.
Delete only saved drafts after confirmation, keep the draft open on error, and
select the first remaining fragment after success. Translate unknown errors
with the same `messageFrom` helper used by `types.vue`.

The page header must contain only a guarded **New fragment** action. Pass all
data and events to `ProductFormFragmentEditor`; Save/Delete belong beside the
form, not in the page masthead.

- [ ] **Step 7: Run focused workbench, component, store, route, and service tests**

Run: `bunx vitest --config vitest.config.ts products/tests/product-form-fragment-workbench.spec.ts products/tests/product-form-fragment-editor-component.spec.ts products/tests/product-schema-store.spec.ts products/tests/product-form-routes.spec.ts products/tests/schema-admin-service.spec.ts`

Expected: all five files pass.

- [ ] **Step 8: Commit page integration**

```bash
git add products/app/stores/product-schema.ts products/app/pages/admin/products/fragments.vue products/tests/product-form-fragment-workbench.spec.ts products/tests/product-schema-store.spec.ts
git commit -m "feat(products): integrate fragment browse and edit workflow"
```

---

### Task 5: Verify the Admin Workflow and Persist Results

**Files:**
- Create: `products/docs/implementation_results/2026-07-21-form-fragment-overview-editing.md`
- Modify when necessary: only files already listed in this plan when verification exposes a regression.

**Interfaces:**
- Consumes: completed fragment workflow from Tasks 1–4.
- Produces: reproducible verification evidence and task documentation.

- [ ] **Step 1: Run the full products and orders regression suite**

Run: `bunx vitest --config vitest.config.ts products/tests orders/tests`

Expected: every test passes, including the production consumer build.

- [ ] **Step 2: Run static repository checks**

Run: `git diff --check`

Expected: no output and exit code 0.

- [ ] **Step 3: Verify the page in an authenticated browser session**

Open `/admin/products/fragments` in the current consumer. If authentication is
required, use the configured password API in the same browser context. Verify:

1. the first fragment is selected automatically;
2. selecting a list item changes the read-only summary only;
3. summary metrics and referencing Product Type names are accurate;
4. Edit opens populated controls without mutating the saved list item;
5. New fragment dynamically follows name-to-slug changes until customization;
6. New and saved-list actions are disabled during editing;
7. Cancel returns to the prior overview;
8. referenced-fragment deletion reports an error and leaves the fragment open;
9. layout remains usable at desktop and narrow viewport widths;
10. no console or page errors occur.

- [ ] **Step 4: Write the implementation result**

Record the implemented state model, list/summary content, dynamic slug policy,
server deletion guard, touched APIs, focused test counts, full suite counts,
browser observations, and any intentionally deferred behavior. Do not claim a
check passed unless its output was observed in this execution.

- [ ] **Step 5: Re-run verification after documentation**

Run: `bunx vitest --config vitest.config.ts products/tests orders/tests && git diff --check`

Expected: all tests pass and the diff check is clean.

- [ ] **Step 6: Commit verified results**

```bash
git add products/docs/implementation_results/2026-07-21-form-fragment-overview-editing.md
git commit -m "docs(products): record fragment overview editing"
```
