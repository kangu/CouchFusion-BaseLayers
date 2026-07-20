# Mutable Product Types Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace draft/publish/version schema management with immediately usable mutable product types, explicit add/save/delete controls, dynamic name-to-slug behavior, and current-contract catalog validation.

**Architecture:** A `ProductTypeDocument` stores both its authoring inputs (`fragmentIds`, `localLayout`) and its server-resolved current contract (`resolvedLayout`, `definitions`). The form service materializes that contract on every type save; catalog and editor code load the current type directly. Product documents, public responses, migration output, APIs, permissions, and admin UI contain no publication or schema-version state.

**Tech Stack:** Nuxt 3/4 layers, Vue 3 Composition API, Pinia, TypeScript, H3/Nitro APIs, CouchDB documents/views, Vitest, Vue Test Utils, jsdom.

## Global Constraints

- Keep reusable fields, fragments, visual categories, sections, placements, renderer validation, and simple/variant commerce modes.
- A type remains local until the user explicitly clicks **Add type**; every saved type is immediately usable.
- Existing types are overwritten revision-safely through **Save type**; there is no draft, publish, preview, version, or rollback lifecycle.
- Type deletion is revision-safe and must fail with `PRODUCT_TYPE_IN_USE` when any product references the type.
- Type deletion never cascades to products, SKUs, inventory, orders, fields, or fragments.
- Changing commerce mode for a populated type must fail with `COMMERCE_MODE_MIGRATION_REQUIRED`.
- A new type slug follows its name until the user manually edits the slug.
- Existing `product_schema_version` documents are ignored, not destructively deleted.
- Preserve unknown product dynamic values unless an explicit migration removes them.
- Do not modify consuming app repositories or unrelated dirty `admin_workspace`/`content` files.
- Add tests before each production behavior and observe the expected red failure.
- Persist final task results in `products/docs/implementation_results`.

---

## File structure and responsibilities

- `products/app/types/schema.ts` — reusable field/fragment types and the authoritative mutable `ProductTypeDocument`; remove schema-version types.
- `products/app/types/products.ts` — product/SKU documents without `schemaVersion`.
- `products/app/utils/schema-resolution.ts` — retain the resolver algorithm but return the resolved current contract embedded in a type.
- `products/app/utils/product-type-editor.ts` — pure slug generation and new-type draft construction.
- `products/server/services/schema-admin-service.ts` — field/fragment CRUD plus authoritative type materialization and guarded type deletion.
- `products/server/services/catalog-service.ts` — validate/render against the current type document.
- `products/app/stores/product-schema.ts` — authoring workspace store without publication/version state; add delete action and new routes.
- `products/app/components/builder/ProductTypeEditor.vue` — testable saved-selector, create/edit state, form-local actions, and slug synchronization UI.
- `products/app/pages/admin/products/types.vue` — orchestrate the type editor and store.
- `products/app/pages/admin/products/new.vue`, `[id].vue`, and editor components — consume current types directly.
- `products/server/api/admin/products/{fields,fragments,types}` — current authoring APIs with form/type capabilities.
- `products/app/utils/legacy-orders-mapping.ts` and `products/server/services/migration-service.ts` — generate current type contracts with no version documents.
- `products/utils/design-documents.ts` — remove the schema-version view; keep schema-entity and product-by-type queries.
- `products/server/utils/capabilities.ts` — replace schema edit/publish permissions with forms/types management.
- `products/docs/**`, `products/agents.md`, and `orders/**` references — describe and consume current mutable types.

---

### Task 1: Define the mutable type contract and editor utilities

**Files:**
- Modify: `products/app/types/schema.ts`
- Modify: `products/app/types/products.ts`
- Modify: `products/app/utils/schema-resolution.ts`
- Create: `products/app/utils/product-type-editor.ts`
- Modify: `products/tests/schema-resolution.spec.ts`
- Create: `products/tests/product-type-editor.spec.ts`
- Modify: `products/tests/commerce-documents.spec.ts`
- Modify: `products/app/utils/commerce-documents.ts`

**Interfaces:**
- Produces: `ProductTypeDocument` with `resolvedLayout` and `definitions`.
- Produces: `ResolvedProductTypeContract`.
- Produces: `slugifyProductTypeName(value: string): string`.
- Produces: `createProductTypeDraft(sequence: number): ProductTypeDocument`.
- Removes: `ProductSchemaVersionDocument`, `publishedVersion`, and product `schemaVersion` from core construction paths.

- [ ] **Step 1: Write failing resolver and slug tests**

Add assertions equivalent to:

```ts
it("materializes the current resolved contract on a product type", () => {
  const resolved = resolveProductSchema({
    type,
    fragments: [fragment],
    definitions: [field],
    availableRendererIds: ["core:text"],
  });

  expect(resolved).toEqual({
    resolvedLayout: expect.objectContaining({ categories: expect.any(Array) }),
    definitions: { [field.id]: expect.objectContaining({ id: field.id }) },
  });
});

it("generates a stable URL slug from a product type name", () => {
  expect(slugifyProductTypeName("  Café Table / Large  ")).toBe("cafe-table-large");
});

it("creates a local type with no CouchDB revision", () => {
  expect(createProductTypeDraft(2)).toMatchObject({
    _id: "product_type:product-type-2",
    id: "product-type-2",
    name: "Product type 2",
    slug: "product-type-2",
    commerceMode: "simple",
    fragmentIds: [],
    localLayout: { categories: [] },
  });
  expect(createProductTypeDraft(2)._rev).toBeUndefined();
});
```

Update commerce construction expectations so neither input nor output contains `schemaVersion`.

- [ ] **Step 2: Run the focused tests and verify red**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/schema-resolution.spec.ts \
  products/tests/product-type-editor.spec.ts \
  products/tests/commerce-documents.spec.ts
```

Expected: FAIL because editor utilities/current contract do not exist and commerce documents still require `schemaVersion`.

- [ ] **Step 3: Implement the mutable types and utilities**

Use this final type shape:

```ts
export type ProductFieldDefinitionSnapshot = Omit<
  ProductFieldDefinitionDocument,
  "_id" | "_rev"
>;

export interface ProductTypeDocument {
  _id: string;
  _rev?: string;
  type: "product_type";
  id: string;
  name: string;
  slug: string;
  commerceMode: ProductCommerceMode;
  fragmentIds: string[];
  localLayout: ProductFormLayout;
  resolvedLayout: ProductFormLayout;
  definitions: Record<string, ProductFieldDefinitionSnapshot>;
  createdAt: string;
  updatedAt: string;
}

export interface ResolvedProductTypeContract {
  resolvedLayout: ProductFormLayout;
  definitions: Record<string, ProductFieldDefinitionSnapshot>;
}
```

Make `resolveProductSchema()` return only the current contract:

```ts
return {
  resolvedLayout: { categories },
  definitions: Object.fromEntries(referencedDefinitions),
};
```

Implement slug normalization with Unicode decomposition:

```ts
export const slugifyProductTypeName = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
```

Construct new drafts with empty resolved values; the server overwrites them on save. Remove `schemaVersion` from `ProductDocument`, `ProductAggregateInput`, and `buildProductAggregate()`.

- [ ] **Step 4: Run the focused tests and verify green**

Run the Step 2 command.

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add products/app/types products/app/utils/schema-resolution.ts \
  products/app/utils/product-type-editor.ts products/app/utils/commerce-documents.ts \
  products/tests/schema-resolution.spec.ts \
  products/tests/product-type-editor.spec.ts products/tests/commerce-documents.spec.ts
git commit -m "refactor(products): define mutable product type contracts"
```

---

### Task 2: Materialize, save, and safely delete current product types

**Files:**
- Modify: `products/server/services/schema-admin-service.ts`
- Modify: `products/tests/schema-admin-service.spec.ts`
- Modify: `products/server/utils/capabilities.ts`
- Modify: `products/tests/capabilities.spec.ts`
- Create: `products/server/api/admin/products/fields/index.get.ts`
- Create: `products/server/api/admin/products/fields/index.post.ts`
- Create: `products/server/api/admin/products/fragments/index.get.ts`
- Create: `products/server/api/admin/products/fragments/index.post.ts`
- Create: `products/server/api/admin/products/types/index.get.ts`
- Create: `products/server/api/admin/products/types/index.post.ts`
- Create: `products/server/api/admin/products/types/[id].put.ts`
- Create: `products/server/api/admin/products/types/[id].delete.ts`
- Create: `products/tests/product-form-routes.spec.ts`

**Interfaces:**
- Produces: `saveProductType(input): Promise<ProductTypeDocument>` with authoritative resolution.
- Produces: `deleteProductType(id: string, expectedRevision: string): Promise<void>`.
- Produces: capabilities `products:forms:manage` and `products:types:manage`.

- [ ] **Step 1: Write failing service tests for resolution, update guards, and deletion**

Extend the persistence fake with:

```ts
getFragments(ids: string[]): Promise<ProductFormFragmentDocument[]>;
getDefinitions(): Promise<ProductFieldDefinitionDocument[]>;
findProductTypeBySlug(slug: string): Promise<ProductTypeDocument | null>;
hasProducts(productTypeId: string): Promise<boolean>;
remove(id: string, revision: string): Promise<void>;
```

Add tests:

```ts
it("stores the resolved current contract when adding a type", async () => {
  const saved = await service.saveProductType(typeInput);
  expect(saved).toMatchObject({
    resolvedLayout: fragment.layout,
    definitions: { [field.id]: expect.objectContaining({ id: field.id }) },
  });
  expect(saved).not.toHaveProperty("publishedVersion");
});

it("blocks commerce-mode changes for a populated type", async () => {
  persistence.hasProducts = async () => true;
  await expect(service.saveProductType({ ...existing, commerceMode: "variant" }))
    .rejects.toThrow("COMMERCE_MODE_MIGRATION_REQUIRED");
});

it("blocks deleting a referenced type", async () => {
  persistence.hasProducts = async () => true;
  await expect(service.deleteProductType("standard", "1-a"))
    .rejects.toThrow("PRODUCT_TYPE_IN_USE");
});

it("deletes an unused type with its expected revision", async () => {
  await service.deleteProductType("standard", "1-a");
  expect(removed).toEqual([{ id: "product_type:standard", revision: "1-a" }]);
});
```

Update capability tests to assert the new exact keys and absence of schema publication.

- [ ] **Step 2: Run service/capability tests and verify red**

```bash
bunx vitest --config vitest.config.ts \
  products/tests/schema-admin-service.spec.ts \
  products/tests/capabilities.spec.ts
```

Expected: FAIL on missing persistence members, delete action, materialized contract, and capabilities.

- [ ] **Step 3: Implement the service contract**

Resolve types server-side using:

```ts
const [fragments, definitions] = await Promise.all([
  persistence.getFragments(input.fragmentIds),
  persistence.getDefinitions(),
]);
const resolved = resolveProductSchema({
  type: input as ProductTypeDocument,
  fragments,
  definitions,
  availableRendererIds,
});
const document: ProductTypeDocument = {
  ...input,
  _id: `product_type:${input.id}`,
  type: "product_type",
  resolvedLayout: resolved.resolvedLayout,
  definitions: resolved.definitions,
  createdAt: existing?.createdAt ?? timestamp,
  updatedAt: timestamp,
};
```

Before save, reject a conflicting slug. When commerce mode differs from an existing type, query `hasProducts()` and reject populated types. Implement deletion with type/revision lookup, `hasProducts()`, and a CouchDB tombstone through `remove()`.

Use these capabilities:

```ts
| "products:forms:manage"
| "products:types:manage"
```

Both default to `['admin']`.

- [ ] **Step 4: Write failing canonical route test**

Import all eight new modules in `product-form-routes.spec.ts` and expect every default export to be a function. Assert source files use `products:forms:manage` for fields/fragments and `products:types:manage` for types.

- [ ] **Step 5: Run the route test and verify red**

```bash
bunx vitest --config vitest.config.ts products/tests/product-form-routes.spec.ts
```

Expected: FAIL because canonical non-schema routes do not exist.

- [ ] **Step 6: Implement the canonical route handlers**

Use POST for add, PUT for update, and DELETE body `{ revision: string }`. The delete handler must validate both router ID and revision and return `{ data: { id }, issues: [] }` only after successful deletion.

- [ ] **Step 7: Run Task 2 tests and verify green**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/schema-admin-service.spec.ts \
  products/tests/capabilities.spec.ts \
  products/tests/product-form-routes.spec.ts
```

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add products/server/services/schema-admin-service.ts \
  products/server/utils/capabilities.ts products/server/api/admin/products/fields \
  products/server/api/admin/products/fragments products/server/api/admin/products/types \
  products/tests/schema-admin-service.spec.ts products/tests/capabilities.spec.ts \
  products/tests/product-form-routes.spec.ts
git commit -m "feat(products): add mutable product type APIs"
```

---

### Task 3: Make type creation, saving, deletion, and slug behavior explicit in admin

**Files:**
- Create: `products/app/components/builder/ProductTypeEditor.vue`
- Modify: `products/app/pages/admin/products/types.vue`
- Modify: `products/app/stores/product-schema.ts`
- Modify: `products/app/pages/admin/products/fields.vue`
- Modify: `products/app/pages/admin/products/fragments.vue`
- Create: `products/tests/product-type-editor-component.spec.ts`

**Interfaces:**
- `ProductTypeEditor` consumes `modelValue`, `savedTypes`, `fields`, `fragments`, and busy flags.
- Emits `update:modelValue`, `select`, `new`, `save`, and `delete`.
- Store produces `deleteType(type): Promise<void>` and uses canonical authoring routes.

- [ ] **Step 1: Write a failing component interaction test**

Mount the component with Vue Test Utils and verify:

```ts
it("shows an explicit empty saved-type state", () => {
  const wrapper = mount(ProductTypeEditor, { props: emptyProps });
  expect(wrapper.get('[data-testid="saved-types"]').attributes("disabled"))
    .toBeDefined();
  expect(wrapper.text()).toContain("No saved types yet");
});

it("keeps a new type local and updates its slug until customized", async () => {
  const wrapper = mount(ProductTypeEditor, { props: newTypeProps });
  expect(wrapper.text()).toContain("New unsaved type");
  expect(wrapper.get('[data-testid="save-type"]').text()).toBe("Add type");

  await wrapper.get('[data-testid="type-name"]').setValue("Dining Table Large");
  expect(lastModel(wrapper).slug).toBe("dining-table-large");

  await wrapper.setProps({ modelValue: lastModel(wrapper) });
  await wrapper.get('[data-testid="type-slug"]').setValue("custom-table");
  await wrapper.setProps({ modelValue: lastModel(wrapper) });
  await wrapper.get('[data-testid="type-name"]').setValue("Renamed Table");
  expect(lastModel(wrapper).slug).toBe("custom-table");
});

it("shows save and delete controls for a persisted type", () => {
  const wrapper = mount(ProductTypeEditor, { props: persistedProps });
  expect(wrapper.get('[data-testid="save-type"]').text()).toBe("Save type");
  expect(wrapper.get('[data-testid="delete-type"]').exists()).toBe(true);
  expect(wrapper.text()).not.toContain("Publish");
});
```

- [ ] **Step 2: Run the component test and verify red**

```bash
bunx vitest --config vitest.config.ts products/tests/product-type-editor-component.spec.ts
```

Expected: FAIL because the component does not exist.

- [ ] **Step 3: Implement `ProductTypeEditor.vue`**

Use a two-column workbench matching the existing editorial/industrial visual language. Keep native labeled controls and the existing `ProductFormBuilder`. Place the saved selector and status above form fields, and actions immediately below fragment controls:

```vue
<p class="editor-state" data-testid="type-state">
  {{ modelValue?._rev ? 'Editing saved type' : 'New unsaved type' }}
</p>
<label>
  Saved types
  <select data-testid="saved-types" :disabled="savedTypes.length === 0">
    <option value="">
      {{ savedTypes.length ? 'Choose a saved type…' : 'No saved types yet' }}
    </option>
  </select>
</label>
<label>Name <input data-testid="type-name" /></label>
<label>Slug <input data-testid="type-slug" /></label>
<div class="form-actions">
  <button data-testid="save-type" type="button" :disabled="saving">
    {{ saving ? (modelValue?._rev ? 'Saving…' : 'Adding…') : (modelValue?._rev ? 'Save type' : 'Add type') }}
  </button>
  <button v-if="modelValue?._rev" data-testid="delete-type" type="button" :disabled="deleting">
    {{ deleting ? 'Deleting…' : 'Delete type' }}
  </button>
</div>
```

Track `slugCustomized` locally. Reset it on new/select. Name input generates a slug only for a revisionless type while customization is false; the slug input sets customization true.

- [ ] **Step 4: Implement page/store orchestration**

Remove `activeVersion`, `loadVersion`, `publishType`, and `publishing`. Use:

```ts
async saveType(type: ProductTypeDocument) {
  const isNew = !type._rev;
  const response = await $fetch<ApiEnvelope<ProductTypeDocument>>(
    isNew
      ? "/api/admin/products/types"
      : `/api/admin/products/types/${encodeURIComponent(type.id)}`,
    { method: isNew ? "POST" : "PUT", body: type },
  );
  // insert or replace response.data
  return response.data;
}

async deleteType(type: ProductTypeDocument) {
  if (!type._rev) return;
  await $fetch(`/api/admin/products/types/${encodeURIComponent(type.id)}`, {
    method: "DELETE",
    body: { revision: type._rev },
  });
  this.productTypes = this.productTypes.filter((item) => item.id !== type.id);
}
```

Update field/fragment requests to `/api/admin/products/fields` and `/api/admin/products/fragments`. The page header contains only **New type**; `ProductTypeEditor` owns add/save/delete.

- [ ] **Step 5: Run the component, schema-admin, and form-builder tests**

```bash
bunx vitest --config vitest.config.ts \
  products/tests/product-type-editor-component.spec.ts \
  products/tests/schema-admin-service.spec.ts \
  products/tests/form-builder.spec.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add products/app/components/builder/ProductTypeEditor.vue \
  products/app/pages/admin/products/types.vue products/app/pages/admin/products/fields.vue \
  products/app/pages/admin/products/fragments.vue products/app/stores/product-schema.ts \
  products/tests/product-type-editor-component.spec.ts
git commit -m "feat(products): simplify product type administration"
```

---

### Task 4: Validate and render catalog products against current types

**Files:**
- Modify: `products/server/services/catalog-service.ts`
- Modify: `products/tests/catalog-service.spec.ts`
- Modify: `products/tests/public-mapping.spec.ts`
- Modify: `products/app/components/editor/ProductEditor.vue`
- Modify: `products/app/components/editor/ProductSkuEditor.vue`
- Modify: `products/app/pages/admin/products/new.vue`
- Modify: `products/app/pages/admin/products/[id].vue`
- Modify: `products/tests/product-editor.spec.ts`
- Modify: `orders/tests/products-client.spec.ts`
- Modify if necessary: `orders/server/utils/products-client.ts`

**Interfaces:**
- Replaces persistence `getPublishedSchema`/`getSchema` with `getProductType(productTypeId)`.
- `ProductEditor` and `ProductSkuEditor` consume `productType: ProductTypeDocument`.
- `PublicProductAggregate` omits `schemaVersion`.

- [ ] **Step 1: Rewrite catalog tests first and verify red**

Use a current type fixture:

```ts
const productType: ProductTypeDocument = {
  _id: "product_type:standard",
  _rev: "1-type",
  type: "product_type",
  id: "standard",
  name: "Standard",
  slug: "standard",
  commerceMode: "simple",
  fragmentIds: [],
  localLayout: { categories: [] },
  resolvedLayout: layout,
  definitions,
  createdAt: now,
  updatedAt: now,
};
```

Change persistence fakes to `getProductType`, delete version fixtures, and assert:

```ts
expect(saved.product).not.toHaveProperty("schemaVersion");
expect(publicProduct).not.toHaveProperty("schemaVersion");
expect(persistence.getProductType).toHaveBeenCalledWith("standard");
```

Add a compatibility test where an existing raw product object contains `schemaVersion: 2`; reading succeeds and public output omits it.

- [ ] **Step 2: Run catalog/public/editor tests and verify red**

```bash
bunx vitest --config vitest.config.ts \
  products/tests/catalog-service.spec.ts \
  products/tests/public-mapping.spec.ts \
  products/tests/product-editor.spec.ts \
  orders/tests/products-client.spec.ts
```

Expected: FAIL because catalog and editors still load schema versions.

- [ ] **Step 3: Replace catalog schema reads with current type reads**

Define:

```ts
export interface CatalogPersistence {
  getProductType(productTypeId: string): Promise<ProductTypeDocument | null>;
  // retain product, SKU, lookup, write, and list methods
}
```

Change effective-definition and public-value helpers to accept `ProductTypeDocument`, read `resolvedLayout` and `definitions`, and load the type for save, SKU save, public detail, and public list operations. Use errors:

```ts
PRODUCT_TYPE_NOT_FOUND: <id>
COMMERCE_MODE_MISMATCH: <id>
```

Do not read any `product_schema_version` document.

- [ ] **Step 4: Update product pages and editors**

The new-product page lists all saved types and assigns the selected type directly:

```ts
const productType = computed(() =>
  schemas.productTypes.find((item) => item.id === selectedTypeId.value) ?? null,
);
```

The edit page loads workspace plus product data, resolves the product type by `productTypeId`, and renders the editor when both exist. Change props from `schema` to `productType`; use `productType.resolvedLayout` and `productType.definitions`.

- [ ] **Step 5: Update orders contract fixtures**

Remove `schemaVersion` expectations from product aggregates and order-products client fixtures. Preserve immutable purchase snapshots; order immutability is unrelated to mutable product forms.

- [ ] **Step 6: Run Task 4 tests and verify green**

Run the Step 2 command plus:

```bash
bunx vitest --config vitest.config.ts products/tests/commerce-documents.spec.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add products/server/services/catalog-service.ts products/app/components/editor \
  products/app/pages/admin/products/new.vue products/app/pages/admin/products/'[id]'.vue \
  products/tests/catalog-service.spec.ts products/tests/public-mapping.spec.ts \
  products/tests/product-editor.spec.ts products/tests/commerce-documents.spec.ts \
  orders/server/utils/products-client.ts orders/tests/products-client.spec.ts
git commit -m "refactor(products): validate catalog against current types"
```

---

### Task 5: Remove version documents from legacy migration

**Files:**
- Modify: `products/app/utils/legacy-orders-mapping.ts`
- Modify: `products/server/services/migration-service.ts`
- Modify: `products/tests/legacy-migration.spec.ts`

**Interfaces:**
- `LegacyScaffoldDocument` no longer includes `ProductSchemaVersionDocument`.
- `createLegacyCatalogScaffold()` returns definitions, fragment, and one materialized current type.
- `mapLegacyOrdersProduct()` returns products without `schemaVersion`.

- [ ] **Step 1: Write failing migration assertions**

```ts
const scaffold = createLegacyCatalogScaffold("my-shop", now);
expect(scaffold.some((document) => document.type === "product_schema_version"))
  .toBe(false);
expect(scaffold.find((document) => document.type === "product_type"))
  .toMatchObject({
    resolvedLayout: expect.objectContaining({ categories: expect.any(Array) }),
    definitions: expect.objectContaining({}),
  });

const mapped = mapLegacyOrdersProduct("my-shop", legacy, "legacy", now);
expect(mapped.product).not.toHaveProperty("schemaVersion");
```

Update expected created counts by removing one schema-version document.

- [ ] **Step 2: Run migration tests and verify red**

```bash
bunx vitest --config vitest.config.ts products/tests/legacy-migration.spec.ts
```

Expected: FAIL because scaffold and product mapping still create version metadata.

- [ ] **Step 3: Materialize the migration type directly**

Create the product type from the fragment and definitions:

```ts
const productType: ProductTypeDocument = {
  _id: `product_type:${fragmentId}`,
  type: "product_type",
  id: fragmentId,
  name: `${appSlug} legacy product`,
  slug: fragmentId,
  commerceMode: "simple",
  fragmentIds: [fragmentId],
  localLayout: { categories: [] },
  resolvedLayout: structuredClone(fragment.layout),
  definitions: Object.fromEntries(
    definitions.map(({ _id, _rev, ...definition }) => [definition.id, definition]),
  ),
  createdAt: timestamp,
  updatedAt: timestamp,
};
return [...definitions, fragment, productType];
```

Remove schema-version types from migration unions and remove `schemaVersion` from mapped products and parity assumptions.

- [ ] **Step 4: Run migration and catalog tests**

```bash
bunx vitest --config vitest.config.ts \
  products/tests/legacy-migration.spec.ts \
  products/tests/catalog-service.spec.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add products/app/utils/legacy-orders-mapping.ts \
  products/server/services/migration-service.ts products/tests/legacy-migration.spec.ts
git commit -m "refactor(products): migrate catalogs to current type contracts"
```

---

### Task 6: Delete obsolete publication code and views

**Files:**
- Delete: `products/server/services/schema-service.ts`
- Delete: `products/server/api/admin/products/schema/fields/index.get.ts`
- Delete: `products/server/api/admin/products/schema/fields/index.post.ts`
- Delete: `products/server/api/admin/products/schema/fragments/index.get.ts`
- Delete: `products/server/api/admin/products/schema/fragments/index.post.ts`
- Delete: `products/server/api/admin/products/schema/types/index.get.ts`
- Delete: `products/server/api/admin/products/schema/types/index.post.ts`
- Delete: `products/server/api/admin/products/schema/types/[id].put.ts`
- Delete: `products/server/api/admin/products/schema/types/[id]/publish.post.ts`
- Delete: `products/server/api/admin/products/schema/types/[id]/versions/[version].get.ts`
- Delete: `products/app/components/builder/ProductSchemaDiff.vue`
- Delete: `products/tests/schema-publication.spec.ts`
- Modify: `products/utils/design-documents.ts`
- Modify: `products/tests/database.spec.ts`
- Modify: `products/tests/server-boundaries.spec.ts`
- Modify: `products/tests/consumer-build.spec.ts`

**Interfaces:**
- Removes all runtime routes/services/views that address versioned schemas.
- Retains `schema_entities_by_type` temporarily as the CouchDB query name for fields/fragments/types; renaming the design view is unnecessary data churn and does not expose schema lifecycle to users.

- [ ] **Step 1: Write a failing lifecycle-absence test**

Replace `server-boundaries.spec.ts` with assertions over production source/file presence:

```ts
expect(existsSync("products/server/services/schema-service.ts")).toBe(false);
expect(existsSync("products/server/api/admin/products/schema")).toBe(false);
expect(JSON.stringify(productsDesignDocument.views))
  .not.toContain("product_schema_version");
expect(productsDesignDocument.views)
  .not.toHaveProperty("schema_versions_by_product_type");
```

Also assert `types.vue`, `new.vue`, product types/store, and catalog source contain none of:

```text
publishedVersion
schemaVersion
Publish
publishType
loadVersion
activeVersion
```

- [ ] **Step 2: Run lifecycle boundary tests and verify red**

```bash
bunx vitest --config vitest.config.ts \
  products/tests/server-boundaries.spec.ts \
  products/tests/database.spec.ts
```

Expected: FAIL while obsolete files/view/references exist.

- [ ] **Step 3: Delete lifecycle files and remove the view**

Use `apply_patch` deletions. Remove `schema_versions_by_product_type` from `productsDesignDocument.views`; do not delete old CouchDB documents. Update database view expectations.

- [ ] **Step 4: Run all products tests except the production-build contract**

```bash
bunx vitest --config vitest.config.ts products/tests \
  --exclude products/tests/consumer-build.spec.ts
```

Expected: PASS with no imports of deleted lifecycle modules.

- [ ] **Step 5: Commit**

```bash
git add products/server/services products/server/api/admin/products \
  products/app/components/builder products/utils/design-documents.ts \
  products/tests
git commit -m "refactor(products): remove schema publication lifecycle"
```

---

### Task 7: Update active documentation and adoption guidance

**Files:**
- Modify: `products/agents.md`
- Modify: `products/docs/README.md`
- Modify: `products/docs/getting-started-new-app.md`
- Modify: `products/docs/consumer-adoption-checklist.md`
- Create: `products/docs/implementation_results/2026-07-20-mutable-product-types.md`
- Modify: `products/docs/implementation_results/2026-07-19-products-layer-complete.md`
- Modify: `products/docs/implementation_results/2026-07-19-products-admin-workspace.md`
- Modify: `products/docs/implementation_results/2026-07-19-products-catalog.md`
- Modify: `products/docs/implementation_results/2026-07-19-products-legacy-migration.md`
- Modify: `products/docs/implementation_results/2026-07-19-products-schema-publication.md`
- Modify: `orders/agents.md`
- Modify: `orders/docs/implementation_results/2026-07-19-products-layer-extraction.md`

**Interfaces:**
- Current docs describe mutable immediately usable types and canonical form/type routes.
- Historical 2026-07-19 design/plan remain unchanged as historical records.

- [ ] **Step 1: Update current documentation**

Document this exact author flow:

```text
Fields → Fragments → New type → Add type → New product
```

Remove instructions to publish, inspect versions, configure `products:schema:publish`, or expect schema-version metadata. Document `products:forms:manage`, `products:types:manage`, dynamic slug behavior, type-in-use deletion protection, and the fact that saving a reusable field/fragment requires re-saving each referencing type to adopt the change.

Mark the old schema-publication implementation result as superseded by the mutable-type design rather than deleting historical documentation.

- [ ] **Step 2: Scan active source/docs for stale lifecycle terminology**

Run:

```bash
rg -n "publishedVersion|schemaVersion|products:schema:publish|products:schema:edit|/schema/types|Publish product type|published product type" \
  products/agents.md products/docs/README.md products/docs/getting-started-new-app.md \
  products/docs/consumer-adoption-checklist.md products/app products/server products/utils orders/agents.md
```

Expected: no matches. Historical specs/plans and explicitly superseded implementation records are excluded from this zero-match rule.

- [ ] **Step 3: Run whitespace/link presence checks**

```bash
git diff --check
test -f products/docs/superpowers/specs/2026-07-20-mutable-product-types-design.md
test -f products/docs/implementation_results/2026-07-20-mutable-product-types.md
```

Expected: exit 0.

- [ ] **Step 4: Commit**

```bash
git add products/agents.md products/docs orders/agents.md \
  orders/docs/implementation_results/2026-07-19-products-layer-extraction.md
git commit -m "docs(products): document mutable product type workflow"
```

---

### Task 8: Full verification and final hardening

**Files:**
- Modify only files implicated by a failing verification command.
- Do not touch unrelated dirty `admin_workspace` or `content` paths.

**Interfaces:**
- Verifies the complete products/orders contract and composed consumer build.

- [ ] **Step 1: Run the complete products and orders suites**

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
```

Expected: every test file and test passes, including the real composed Nuxt production build executed by `consumer-build.spec.ts`.

- [ ] **Step 2: Run a scoped Nuxt type-check diagnostic**

From `products/tests/fixtures/consumer`:

```bash
env \
  COUCHDB_ADMIN_AUTH=YWRtaW46cGFzc3dvcmQ= \
  COUCHDB_COOKIE_SECRET=products-fixture-secret \
  bunx nuxt typecheck
```

Expected for this change: no diagnostics in `products/**` or changed `orders/**` files. Record inherited diagnostics from unrelated layers separately rather than modifying them.

- [ ] **Step 3: Verify the final diff and repository boundary**

```bash
git diff --check
git status --short
git diff --stat
```

Expected: no whitespace errors; only intended products/orders paths are changed or staged; pre-existing unrelated `admin_workspace` and `content` changes remain untouched.

- [ ] **Step 4: Request code review and address only verified findings**

Use `superpowers:requesting-code-review`. Review specifically for stale schema-version reads, type deletion races, commerce-mode safety, current-contract materialization, API authorization, slug customization, migration parity, and public field filtering.

- [ ] **Step 5: Re-run affected tests and the complete suite after review fixes**

Run the focused failing tests first, then:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
git diff --check
```

Expected: all tests pass and diff check exits 0.

- [ ] **Step 6: Commit final hardening if needed**

```bash
git add products orders
git commit -m "fix(products): harden mutable product type lifecycle"
```

Skip this commit when review produces no code changes.
