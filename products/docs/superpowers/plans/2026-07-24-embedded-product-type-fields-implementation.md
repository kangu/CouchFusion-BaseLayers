# Embedded Product Type Fields Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace standalone Product Fields and Form Fragments with core fields embedded directly inside each Product Type's visual categories and sections.

**Architecture:** `ProductTypeDocument.form` becomes the single authoring and runtime contract. Pure helpers derive renderer/value metadata, flatten fields, and validate the embedded tree; Product Type persistence writes the complete form atomically, while catalog and editor code consume it directly.

**Tech Stack:** Nuxt 3/4 layer, Vue 3, TypeScript, Pinia, H3, CouchDB, Vitest, Vue Test Utils, authenticated Chromium QA.

## Global Constraints

- This is a clean break: do not convert or support old Field, Form Fragment, Product Type, Product, or SKU documents.
- Store only the nine bundled core field types: `text`, `textarea`, `number`, `boolean`, `select`, `multiselect`, `money`, `image`, and `sku`.
- Keep visual categories and sections.
- Persist embedded form changes only when the containing Product Type is added or saved.
- Retain revision-safe overwrite, in-use deletion protection, and populated commerce-mode protection.
- Remove custom renderer registration and discovery.
- Remove `products:forms:manage` and `product-forms-manager`; Product Type composition uses `products:types:manage`.
- Preserve unknown Product and SKU dynamic values.
- Keep simple products as one default SKU and variant products as explicit SKUs.
- Do not reintroduce draft, publish, version, preview, or rollback management.
- Do not change storefront-category, inventory, or public catalog route semantics.
- Update only the `products` layer and its direct `orders` compatibility tests.

---

### Task 1: Define the embedded form model and core-field helpers

**Files:**

- Modify: `products/app/types/schema.ts`
- Create: `products/app/utils/product-type-fields.ts`
- Create: `products/tests/product-type-fields.spec.ts`
- Create: `products/tests/fixtures/product-type.ts`
- Delete after replacement: `products/app/utils/schema-resolution.ts`
- Delete after replacement: `products/tests/schema-resolution.spec.ts`

**Interfaces:**

- Produces: `ProductCoreFieldType`, `ProductTypeField`, `ProductTypeFormSection`, `ProductTypeFormCategory`, `ProductTypeForm`, and the simplified `ProductTypeDocument`.
- Produces: `productCoreFieldMetadata`, `resolveProductTypeField`, `flattenProductTypeFields`, `fieldsForProductScope`, `createProductTypeField`, `slugifyProductFieldLabel`, and `assertValidProductTypeForm`.
- Produces fixture helpers used by every later task.

- [ ] **Step 1: Replace schema-resolution tests with failing embedded-field tests**

Create `products/tests/product-type-fields.spec.ts` with tests that require the
new API:

```ts
import { describe, expect, it } from "vitest";
import {
  assertValidProductTypeForm,
  createProductTypeField,
  fieldsForProductScope,
  flattenProductTypeFields,
  productCoreFieldMetadata,
  resolveProductTypeField,
  slugifyProductFieldLabel,
} from "../app/utils/product-type-fields";
import type { ProductTypeForm } from "../app/types/schema";

const form = (fields: ProductTypeForm["categories"][number]["sections"][number]["fields"]): ProductTypeForm => ({
  categories: [{
    id: "details",
    title: "Details",
    description: "",
    sections: [{
      id: "identity",
      title: "Identity",
      description: "",
      fields,
    }],
  }],
});

describe("embedded Product Type fields", () => {
  it("derives runtime metadata from every bundled core type", () => {
    expect(productCoreFieldMetadata).toEqual({
      text: { label: "Text", rendererId: "core:text", valueType: "string", cardinality: "one" },
      textarea: { label: "Textarea", rendererId: "core:textarea", valueType: "string", cardinality: "one" },
      number: { label: "Number", rendererId: "core:number", valueType: "number", cardinality: "one" },
      boolean: { label: "Boolean", rendererId: "core:boolean", valueType: "boolean", cardinality: "one" },
      select: { label: "Select", rendererId: "core:select", valueType: "string", cardinality: "one" },
      multiselect: { label: "Multi-select", rendererId: "core:multiselect", valueType: "string", cardinality: "many" },
      money: { label: "Money", rendererId: "core:money", valueType: "money", cardinality: "one" },
      image: { label: "Image", rendererId: "core:image", valueType: "image", cardinality: "one" },
      sku: { label: "SKU", rendererId: "core:sku", valueType: "string", cardinality: "one" },
    });
  });

  it("creates deterministic fields and forces SKU scope", () => {
    expect(createProductTypeField("text", 2)).toMatchObject({
      id: "field-2",
      key: "text_2",
      label: "Text 2",
      fieldType: "text",
      scope: "product",
      width: "full",
      visible: true,
      options: [],
    });
    expect(createProductTypeField("sku", 3).scope).toBe("sku");
    expect(slugifyProductFieldLabel("  Product Size  ")).toBe("product_size");
  });

  it("flattens, scopes, and resolves embedded fields", () => {
    const product = { ...createProductTypeField("text", 1), id: "name", key: "name" };
    const sku = { ...createProductTypeField("sku", 2), id: "code", key: "code" };
    const hidden = { ...createProductTypeField("boolean", 3), id: "hidden", visible: false };
    expect(flattenProductTypeFields(form([product, sku, hidden])).map((field) => field.id))
      .toEqual(["name", "code", "hidden"]);
    expect(fieldsForProductScope(form([product, sku, hidden]), "product").map((field) => field.id))
      .toEqual(["name"]);
    expect(resolveProductTypeField(sku)).toMatchObject({
      rendererId: "core:sku",
      valueType: "string",
      cardinality: "one",
    });
  });

  it("rejects duplicate IDs and keys, invalid SKU scope, and invalid options", () => {
    const first = { ...createProductTypeField("text", 1), id: "same", key: "same" };
    const duplicate = { ...createProductTypeField("text", 2), id: "same", key: "same" };
    expect(() => assertValidProductTypeForm(form([first, duplicate])))
      .toThrow("INVALID_PRODUCT_TYPE_FORM: duplicate field id same");
    expect(() => assertValidProductTypeForm(form([
      { ...createProductTypeField("sku", 1), scope: "product" },
    ]))).toThrow("INVALID_PRODUCT_TYPE_FORM: SKU fields must use sku scope");
    expect(() => assertValidProductTypeForm(form([
      { ...createProductTypeField("text", 1), options: [{ label: "Wrong", value: "wrong" }] },
    ]))).toThrow("INVALID_PRODUCT_TYPE_FORM: text fields cannot define options");
  });
});
```

- [ ] **Step 2: Run the red phase**

Run:

```bash
bunx vitest --config vitest.config.ts products/tests/product-type-fields.spec.ts
```

Expected: FAIL because `ProductTypeForm`, `ProductTypeField`, and
`product-type-fields.ts` do not exist.

- [ ] **Step 3: Replace the schema types**

Rewrite `products/app/types/schema.ts` so it contains the exact embedded model
from the approved specification and no
`ProductFieldDefinitionDocument`, `ProductFormFragmentDocument`,
`ProductFieldPlacement`, `fragmentIds`, `localLayout`, `resolvedLayout`, or
`definitions`.

Keep runtime-only derived types separate from persistence:

```ts
export interface ProductCoreFieldMetadata {
  label: string;
  rendererId: `core:${ProductCoreFieldType}`;
  valueType: "string" | "number" | "boolean" | "money" | "image";
  cardinality: "one" | "many";
}

export type ResolvedProductTypeField =
  ProductTypeField & ProductCoreFieldMetadata;
```

- [ ] **Step 4: Implement pure core-field helpers**

Create `products/app/utils/product-type-fields.ts` with:

```ts
import type {
  ProductCoreFieldMetadata,
  ProductCoreFieldType,
  ProductTypeField,
  ProductTypeForm,
  ResolvedProductTypeField,
} from "../types/schema";

export const productCoreFieldMetadata:
  Record<ProductCoreFieldType, ProductCoreFieldMetadata> = {
    text: { label: "Text", rendererId: "core:text", valueType: "string", cardinality: "one" },
    textarea: { label: "Textarea", rendererId: "core:textarea", valueType: "string", cardinality: "one" },
    number: { label: "Number", rendererId: "core:number", valueType: "number", cardinality: "one" },
    boolean: { label: "Boolean", rendererId: "core:boolean", valueType: "boolean", cardinality: "one" },
    select: { label: "Select", rendererId: "core:select", valueType: "string", cardinality: "one" },
    multiselect: { label: "Multi-select", rendererId: "core:multiselect", valueType: "string", cardinality: "many" },
    money: { label: "Money", rendererId: "core:money", valueType: "money", cardinality: "one" },
    image: { label: "Image", rendererId: "core:image", valueType: "image", cardinality: "one" },
    sku: { label: "SKU", rendererId: "core:sku", valueType: "string", cardinality: "one" },
  };

export const slugifyProductFieldLabel = (value: string): string =>
  value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

export const createProductTypeField = (
  fieldType: ProductCoreFieldType,
  sequence: number,
): ProductTypeField => {
  const label = `${productCoreFieldMetadata[fieldType].label} ${sequence}`;
  return {
    id: `field-${sequence}`,
    key: slugifyProductFieldLabel(label),
    label,
    fieldType,
    scope: fieldType === "sku" ? "sku" : "product",
    required: false,
    public: true,
    helpText: "",
    width: "full",
    visible: true,
    options: [],
  };
};

export const flattenProductTypeFields = (form: ProductTypeForm): ProductTypeField[] =>
  form.categories.flatMap((category) =>
    category.sections.flatMap((section) => section.fields)
  );

export const fieldsForProductScope = (
  form: ProductTypeForm,
  scope: ProductTypeField["scope"],
): ProductTypeField[] =>
  flattenProductTypeFields(form).filter((field) =>
    field.visible && field.scope === scope
  );

export const resolveProductTypeField = (
  field: ProductTypeField,
): ResolvedProductTypeField => ({
  ...field,
  ...productCoreFieldMetadata[field.fieldType],
});
```

Implement `assertValidProductTypeForm(form)` in the same file. It must validate
the exact constraints from the spec and throw messages prefixed with
`INVALID_PRODUCT_TYPE_FORM:` that identify the offending category, section,
field, or option.

- [ ] **Step 5: Add shared test fixtures**

Create `products/tests/fixtures/product-type.ts`:

```ts
import type {
  ProductCoreFieldType,
  ProductTypeDocument,
  ProductTypeField,
  ProductTypeForm,
} from "../../app/types/schema";
import { createProductTypeField } from "../../app/utils/product-type-fields";

export const embeddedField = (
  id: string,
  fieldType: ProductCoreFieldType = "text",
  patch: Partial<ProductTypeField> = {},
): ProductTypeField => ({
  ...createProductTypeField(fieldType, 1),
  id,
  key: id.replaceAll("-", "_"),
  label: id,
  ...patch,
});

export const embeddedForm = (
  fields: ProductTypeField[] = [],
): ProductTypeForm => ({
  categories: [{
    id: "details",
    title: "Details",
    description: "",
    sections: [{
      id: "main",
      title: "Main",
      description: "",
      fields,
    }],
  }],
});

export const embeddedProductType = (
  patch: Partial<ProductTypeDocument> = {},
): ProductTypeDocument => ({
  _id: "product_type:default",
  _rev: "1-type",
  type: "product_type",
  id: "default",
  name: "Default",
  slug: "default",
  commerceMode: "simple",
  form: embeddedForm(),
  productReferences: [],
  createdAt: "2026-07-24T00:00:00.000Z",
  updatedAt: "2026-07-24T00:00:00.000Z",
  ...patch,
});
```

- [ ] **Step 6: Complete the green phase and remove schema resolution**

Run:

```bash
bunx vitest --config vitest.config.ts products/tests/product-type-fields.spec.ts
```

Expected: PASS.

Delete:

```text
products/app/utils/schema-resolution.ts
products/tests/schema-resolution.spec.ts
```

- [ ] **Step 7: Commit**

```bash
git add products/app/types/schema.ts \
  products/app/utils/product-type-fields.ts \
  products/tests/product-type-fields.spec.ts \
  products/tests/fixtures/product-type.ts \
  products/app/utils/schema-resolution.ts \
  products/tests/schema-resolution.spec.ts
git diff --cached --check
git commit -m "refactor(products): embed fields in product type model"
```

---

### Task 2: Replace schema administration with Product Type persistence

**Files:**

- Create: `products/server/services/product-type-admin-service.ts`
- Modify: `products/server/api/admin/products/types/index.get.ts`
- Modify: `products/server/api/admin/products/types/index.post.ts`
- Modify: `products/server/api/admin/products/types/[id].put.ts`
- Modify: `products/server/api/admin/products/types/[id].delete.ts`
- Modify: `products/server/plugins/init.ts`
- Modify: `products/utils/design-documents.ts`
- Rewrite: `products/tests/schema-admin-service.spec.ts`
- Modify: `products/tests/product-form-routes.spec.ts`
- Delete: `products/server/services/schema-admin-service.ts`
- Delete: `products/server/api/admin/products/fields/index.get.ts`
- Delete: `products/server/api/admin/products/fields/index.post.ts`
- Delete: `products/server/api/admin/products/fields/[id].put.ts`
- Delete: `products/server/api/admin/products/fragments/index.get.ts`
- Delete: `products/server/api/admin/products/fragments/index.post.ts`
- Delete: `products/server/api/admin/products/fragments/[id].put.ts`
- Delete: `products/server/api/admin/products/fragments/[id].delete.ts`
- Delete: `products/server/api/admin/products/renderers/index.get.ts`
- Delete: `products/server/utils/product-form-fragment-errors.ts`
- Delete: `products/server/utils/product-field-errors.ts`
- Delete: `products/server/utils/product-renderer-options.ts`
- Delete obsolete tests: `products/tests/product-field-errors.spec.ts`
- Delete obsolete tests: `products/tests/product-form-fragment-errors.spec.ts`
- Delete obsolete tests: `products/tests/product-renderer-options.spec.ts`

**Interfaces:**

- Consumes: `ProductTypeDocument` and `assertValidProductTypeForm`.
- Produces: `createProductTypeAdminService()` and
  `createRuntimeProductTypeAdminService()`.
- Preserves: `saveProductType`, `listProductTypes`, and `deleteProductType`.

- [ ] **Step 1: Rewrite the service test for Product Types only**

Replace `products/tests/schema-admin-service.spec.ts` with tests importing
`createProductTypeAdminService` and using `embeddedProductType`. Require:

```ts
it("saves one embedded Product Type without resolving external documents", async () => {
  const saved = await service.saveProductType({
    ...embeddedProductType({ _rev: undefined }),
    _id: undefined,
    createdAt: undefined,
    updatedAt: undefined,
  });
  expect(saved).toMatchObject({
    _id: "product_type:default",
    type: "product_type",
    form: embeddedProductType().form,
  });
  expect(persistence.put).toHaveBeenCalledTimes(1);
});

it("ignores old-shape Product Type documents when listing", async () => {
  persistence.listProductTypes.mockResolvedValue([
    embeddedProductType(),
    { _id: "product_type:old", type: "product_type", id: "old", resolvedLayout: { categories: [] } },
  ]);
  await expect(service.listProductTypes()).resolves.toEqual([
    embeddedProductType(),
  ]);
});
```

Keep revision conflict, slug conflict, type-in-use deletion, and populated
commerce-mode tests. Remove all field/fragment save, list, delete, reference,
and materialization tests.

- [ ] **Step 2: Run the red phase**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/schema-admin-service.spec.ts \
  products/tests/product-form-routes.spec.ts
```

Expected: FAIL because the Product Type-only service and removed-route
assertions are not implemented.

- [ ] **Step 3: Implement Product Type-only persistence**

Create `products/server/services/product-type-admin-service.ts` with this
public boundary:

```ts
export interface ProductTypeAdminPersistence {
  listProductTypes(): Promise<unknown[]>;
  get(id: string): Promise<unknown | null>;
  put(document: ProductTypeDocument): Promise<{ id?: string; rev?: string; ok?: boolean }>;
  findProductTypeBySlug(slug: string): Promise<ProductTypeDocument | null>;
  hasProducts(productTypeId: string): Promise<boolean>;
  remove(id: string, revision: string): Promise<void>;
}

export const createProductTypeAdminService = (
  persistence: ProductTypeAdminPersistence = couchProductTypeAdminPersistence,
  now: () => string = () => new Date().toISOString(),
) => ({
  listProductTypes,
  saveProductType,
  deleteProductType,
});

export const createRuntimeProductTypeAdminService = () =>
  createProductTypeAdminService();
```

`saveProductType` must call `assertValidProductTypeForm(input.form)`, trim name
and slug, preserve `productReferences`, reject stale revisions and duplicate
slugs, enforce populated commerce-mode protection, and write one document.

The document guard must require `type === "product_type"` and a valid embedded
`form`. Invalid old-shape documents are filtered from list/slug lookup results.

- [ ] **Step 4: Replace CouchDB views**

In `products/utils/design-documents.ts`, replace
`schema_entities_by_type` with:

```ts
product_types_by_updated_at: {
  map: `function (doc) { if (doc.type === 'product_type' && doc.form && Array.isArray(doc.form.categories)) emit([doc.updatedAt, doc._id], null); }`,
},
product_types_by_slug: {
  map: `function (doc) { if (doc.type === 'product_type' && doc.form && Array.isArray(doc.form.categories) && doc.slug) emit(doc.slug, null); }`,
},
```

Use those views in the CouchDB persistence implementation.

- [ ] **Step 5: Point Product Type routes and initialization at the new service**

Replace every `createRuntimeSchemaAdminService` import in the four Product Type
routes with `createRuntimeProductTypeAdminService`.

Update `products/server/plugins/init.ts` to initialize only the database design
document:

```ts
export const initializeProductsLayer = async (): Promise<void> => {
  const runtimeConfig = useRuntimeConfig();
  validateCouchDBEnvironment();
  await initializeDatabase(
    resolveProductsDatabaseName(runtimeConfig.dbLoginPrefix),
    [productsDesignDocument],
  );
};
```

Do not materialize old Product Types.

- [ ] **Step 6: Delete removed APIs and normalization modules**

Delete every Field, Fragment, and renderer-discovery route and utility listed
in this task. Rewrite `products/tests/product-form-routes.spec.ts` to assert
only the Product Type route modules exist and use `products:types:manage`, and
to assert removed source paths do not exist with `existsSync`.

- [ ] **Step 7: Run the green phase**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/schema-admin-service.spec.ts \
  products/tests/product-form-routes.spec.ts \
  products/tests/product-schema-store.spec.ts
```

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add products/server/services products/server/api/admin/products \
  products/server/plugins/init.ts products/server/utils \
  products/utils/design-documents.ts products/tests
git diff --cached --check
git commit -m "refactor(products): persist embedded product type forms"
```

---

### Task 3: Consume embedded fields in validation, catalog, and product editors

**Files:**

- Modify: `products/app/utils/value-validation.ts`
- Modify: `products/server/services/catalog-service.ts`
- Modify: `products/app/components/editor/ProductDynamicField.vue`
- Modify: `products/app/components/editor/ProductEditor.vue`
- Modify: `products/app/components/editor/ProductSkuEditor.vue`
- Modify: all nine files under `products/app/components/fields/*.vue`
- Replace: `products/app/composables/useProductRendererRegistry.ts`
- Delete: `products/app/utils/renderer-ids.ts`
- Modify tests: `products/tests/value-validation.spec.ts`
- Modify tests: `products/tests/catalog-service.spec.ts`
- Modify tests: `products/tests/public-mapping.spec.ts`
- Modify tests: `products/tests/product-editor.spec.ts`
- Modify tests: `products/tests/renderer-registry.spec.ts`

**Interfaces:**

- Consumes: embedded form helpers from Task 1.
- Produces: static `resolveProductCoreFieldRenderer(fieldType)`.
- Changes: `validateDynamicValues(fields, values, scope)` accepts embedded
  fields and derives runtime value metadata.

- [ ] **Step 1: Rewrite failing runtime tests with embedded fixtures**

Update the five test files to use `embeddedField`, `embeddedForm`, and
`embeddedProductType`. Pin these behaviors:

```ts
it("preserves unknown values while validating embedded product fields", () => {
  const result = validateDynamicValues(
    [embeddedField("name", "text", { required: true, scope: "product" })],
    { name: "Chair", legacy: "keep" },
    "product",
  );
  expect(result).toMatchObject({
    valid: true,
    normalizedValues: { name: "Chair" },
    unknownValues: { legacy: "keep" },
  });
});

it("publishes only public visible embedded fields for the requested scope", () => {
  const type = embeddedProductType({
    form: embeddedForm([
      embeddedField("public-name", "text", { public: true }),
      embeddedField("private-note", "text", { public: false }),
      embeddedField("hidden", "text", { public: true, visible: false }),
    ]),
  });
  expect(mapPublicProductAggregate(aggregate, type).values)
    .toEqual({ "public-name": "Visible" });
});
```

Renderer tests must prove all nine core types resolve and that no
`registerProductRenderer`, `listProductRendererIds`, or clear/reset API remains.

- [ ] **Step 2: Run the red phase**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/value-validation.spec.ts \
  products/tests/catalog-service.spec.ts \
  products/tests/public-mapping.spec.ts \
  products/tests/product-editor.spec.ts \
  products/tests/renderer-registry.spec.ts
```

Expected: FAIL because runtime code still reads resolved layouts and standalone
definitions.

- [ ] **Step 3: Validate embedded fields directly**

Change `validateDynamicValues` to accept `ProductTypeField[]`. For each field,
call `resolveProductTypeField(field)` and use its derived `valueType` and
`cardinality`. Scope support becomes:

```ts
const supportsScope = (
  field: ProductTypeField,
  scope: ProductTypeField["scope"],
): boolean => field.scope === scope;
```

Remove `defaultValue`, `status`, and `both`-scope handling. Keep normalization,
required checks, options checks, issue codes, and unknown-value preservation.

- [ ] **Step 4: Simplify catalog field selection**

In `catalog-service.ts`, remove `toDefinition`, `effectiveDefinitions`, and
`hasCurrentTypeContract`. Replace them with:

```ts
const effectiveFields = (
  productType: ProductTypeDocument,
  scope: ProductTypeField["scope"],
): ProductTypeField[] => fieldsForProductScope(productType.form, scope);

const validateValues = (
  productType: ProductTypeDocument,
  values: Record<string, unknown>,
  scope: ProductTypeField["scope"],
): Record<string, unknown> => {
  const result = validateDynamicValues(
    effectiveFields(productType, scope),
    values,
    scope,
  );
  if (!result.valid) throw new ProductValidationError(result.issues);
  return { ...result.unknownValues, ...result.normalizedValues };
};
```

Public mapping filters `effectiveFields(...).filter((field) => field.public)`.
Product Type availability checks require `productType.form` with categories;
old-shape types return null or `PRODUCT_TYPE_CONTRACT_MISSING` as appropriate.

- [ ] **Step 5: Replace the extensible renderer registry**

Rewrite `useProductRendererRegistry.ts` as a static core map, or rename it to
`useProductCoreFieldRenderer.ts` and update all imports:

```ts
const coreFieldRenderers: Record<ProductCoreFieldType, Component> = {
  text: ProductTextField,
  textarea: ProductTextareaField,
  number: ProductNumberField,
  boolean: ProductBooleanField,
  select: ProductSelectField,
  multiselect: ProductMultiselectField,
  money: ProductMoneyField,
  image: ProductImageField,
  sku: ProductSkuCodeField,
};

export const resolveProductCoreFieldRenderer = (
  fieldType: ProductCoreFieldType,
): Component => coreFieldRenderers[fieldType];
```

Delete `renderer-ids.ts`. Remove registration, listing, duplicate checks, and
runtime configuration.

- [ ] **Step 6: Render embedded fields**

`ProductDynamicField.vue` accepts `field: ProductTypeField`, resolves its
component by `field.fieldType`, and passes the embedded field directly.

All nine core field components accept `ProductTypeField` or
`ResolvedProductTypeField` instead of a CouchDB Field document.

`ProductEditor.vue` iterates `productType.form.categories`, then each section's
visible Product fields. `ProductSkuEditor.vue` and the simple SKU region use
visible SKU fields. Bind values and issues by `field.id`; derive width from
`field.width`.

- [ ] **Step 7: Run the green phase**

Run the same command from Step 2.

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add products/app/utils products/app/composables \
  products/app/components/editor products/app/components/fields \
  products/server/services/catalog-service.ts products/tests
git diff --cached --check
git commit -m "refactor(products): consume embedded type fields"
```

---

### Task 4: Build embedded core fields inside the Product Type editor

**Files:**

- Modify: `products/app/utils/form-builder.ts`
- Modify: `products/app/utils/product-type-editor.ts`
- Modify: `products/app/components/builder/ProductTypeEditor.vue`
- Modify: `products/app/components/builder/ProductFormBuilder.vue`
- Modify: `products/app/components/builder/ProductFormCategory.vue`
- Modify: `products/app/components/builder/ProductFormSection.vue`
- Create: `products/app/components/builder/ProductTypeFieldEditor.vue`
- Create: `products/app/components/builder/ProductFieldOptionsEditor.vue`
- Delete: `products/app/components/builder/ProductFieldPlacement.vue`
- Modify tests: `products/tests/form-builder.spec.ts`
- Modify tests: `products/tests/product-type-editor.spec.ts`
- Modify tests: `products/tests/product-type-editor-component.spec.ts`

**Interfaces:**

- Consumes: `ProductTypeDocument.form` and Task 1 helpers.
- Produces: immutable add/update/remove/move operations for embedded fields.
- Produces: one inline editor per embedded field and a core-type picker per
  section.

- [ ] **Step 1: Write failing builder and editor tests**

Rewrite tests to require:

```ts
it("adds the selected core field directly to a section", async () => {
  const wrapper = mount(ProductFormBuilder, {
    props: { modelValue: embeddedForm() },
  });
  await wrapper.get('[data-testid="field-type-main"]').setValue("number");
  await wrapper.get('[data-testid="add-field-main"]').trigger("click");
  const update = wrapper.emitted("update:modelValue")?.at(-1)?.[0] as ProductTypeForm;
  expect(update.categories[0]!.sections[0]!.fields[0]).toMatchObject({
    id: "field-1",
    fieldType: "number",
    scope: "product",
  });
});

it("keeps a new field key synced until it is manually changed", async () => {
  const wrapper = mount(ProductTypeFieldEditor, {
    props: { field: embeddedField("field-1", "text", { label: "Text 1", key: "text_1" }) },
  });
  await wrapper.get('[data-testid="field-label-field-1"]').setValue("Display name");
  expect(wrapper.emitted("update")?.at(-1)?.[0]).toMatchObject({
    label: "Display name",
    key: "display_name",
  });
  await wrapper.setProps({ field: { ...wrapper.props("field"), key: "custom" } });
  await wrapper.get('[data-testid="field-label-field-1"]').setValue("Changed");
  expect(wrapper.emitted("update")?.at(-1)?.[0]).toMatchObject({ key: "custom" });
});

it("forces SKU scope and shows options only for select types", async () => {
  const original = embeddedField("field-1", "text");
  const wrapper = mount(ProductTypeFieldEditor, {
    props: { field: original, sectionId: "main", sectionOptions: [] },
  });

  await wrapper.get('[data-testid="field-type-field-1"]').setValue("sku");
  const skuUpdate = wrapper.emitted("update")?.at(-1)?.[0] as ProductTypeField;
  expect(skuUpdate).toMatchObject({ fieldType: "sku", scope: "sku" });

  await wrapper.setProps({
    field: { ...original, fieldType: "select", options: [] },
  });
  expect(wrapper.findComponent(ProductFieldOptionsEditor).exists()).toBe(true);

  await wrapper.setProps({
    field: {
      ...original,
      fieldType: "select",
      options: [{ label: "Red", value: "red" }],
    },
  });
  await wrapper.get('[data-testid="field-type-field-1"]').setValue("text");
  const textUpdate = wrapper.emitted("update")?.at(-1)?.[0] as ProductTypeField;
  expect(textUpdate).toMatchObject({ fieldType: "text", options: [] });
});
```

- [ ] **Step 2: Run the red phase**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/form-builder.spec.ts \
  products/tests/product-type-editor.spec.ts \
  products/tests/product-type-editor-component.spec.ts
```

Expected: FAIL because the builder still consumes external definitions and
placements.

- [ ] **Step 3: Rewrite immutable form-builder utilities**

`form-builder.ts` must operate on `section.fields`. Export:

```ts
cloneProductTypeForm(form: ProductTypeForm): ProductTypeForm
listProductTypeFieldIds(form: ProductTypeForm): string[]
addProductTypeField(form: ProductTypeForm, sectionId: string, fieldType: ProductCoreFieldType): ProductTypeForm
updateProductTypeField(form: ProductTypeForm, field: ProductTypeField): ProductTypeForm
removeProductTypeField(form: ProductTypeForm, fieldId: string): ProductTypeForm
moveProductTypeField(form: ProductTypeForm, fieldId: string, delta: number): ProductTypeForm
moveProductTypeFieldToSection(form: ProductTypeForm, fieldId: string, sectionId: string): ProductTypeForm
```

Field sequence selection scans existing `field-N` IDs until it finds the first
unused sequence. Remove fragment insertion and placement helpers.

- [ ] **Step 4: Update Product Type drafts**

`createProductTypeDraft()` returns `form: { categories: [] }` and no legacy
contract properties.

- [ ] **Step 5: Implement the inline field editor**

Create `ProductTypeFieldEditor.vue` with stable test IDs:

```text
field-label-<id>
field-key-<id>
field-type-<id>
field-scope-<id>
field-required-<id>
field-public-<id>
field-help-<id>
field-width-<id>
field-visible-<id>
move-field-up-<id>
move-field-down-<id>
move-field-section-<id>
remove-field-<id>
```

When the label changes, synchronize the key only if the current key equals
`slugifyProductFieldLabel(previousLabel)`. When field type changes to `sku`,
force scope to `sku`. When changing away from `select`/`multiselect`, clear
options.

Create `ProductFieldOptionsEditor.vue` with Add option, label/value inputs, and
Remove option actions. It emits a new options array and never persists
independently.

- [ ] **Step 6: Rewrite the form hierarchy components**

`ProductFormBuilder` accepts only:

```ts
{
  modelValue: ProductTypeForm;
  readonly?: boolean;
}
```

`ProductFormSection` owns a local `selectedFieldType` defaulting to `text`,
renders the nine core options in `data-testid="field-type-<section-id>"`, and
emits `add-field` from `data-testid="add-field-<section-id>"`.

Render `ProductTypeFieldEditor` for each `section.fields` item. Preserve
category/section add, edit, reorder, and field move/remove behavior. Delete all
fragment and external-definition props and UI.

- [ ] **Step 7: Simplify Product Type editor metrics and props**

Remove `fields` and `fragments` props and the reusable-fragments fieldset.
Edit `modelValue.form`. Summary metrics contain Categories, Sections, and
Fields only; Fields is the flattened embedded count.

- [ ] **Step 8: Run the green phase**

Run the same command from Step 2.

Expected: PASS with no Fragment or standalone Field fixtures.

- [ ] **Step 9: Commit**

```bash
git add products/app/components/builder products/app/utils/form-builder.ts \
  products/app/utils/product-type-editor.ts products/tests/form-builder.spec.ts \
  products/tests/product-type-editor.spec.ts \
  products/tests/product-type-editor-component.spec.ts
git diff --cached --check
git commit -m "feat(products): compose core fields inside product types"
```

---

### Task 5: Remove standalone admin workspaces and form permissions

**Files:**

- Modify: `products/app/stores/product-schema.ts`
- Modify: `products/app/pages/admin/products/types.vue`
- Modify: `products/app/utils/admin-config.ts`
- Modify: `products/server/utils/capabilities.ts`
- Modify: `products/nuxt.config.ts`
- Modify: `products/app/assets/css/products-admin.css`
- Delete: `products/app/pages/admin/products/fields.vue`
- Delete: `products/app/pages/admin/products/fragments.vue`
- Delete: `products/app/components/builder/ProductFieldEditor.vue`
- Delete: `products/app/components/builder/ProductFormFragmentEditor.vue`
- Delete: `products/app/utils/product-field-editor.ts`
- Delete: `products/app/utils/product-field-workbench.ts`
- Delete: `products/app/utils/product-form-fragment-editor.ts`
- Delete: `products/app/utils/product-form-fragment-workbench.ts`
- Rewrite tests: `products/tests/admin-navigation.spec.ts`
- Rewrite tests: `products/tests/capabilities.spec.ts`
- Modify tests: `products/tests/product-schema-store.spec.ts`
- Modify tests: `products/tests/products-admin-visual-system.spec.ts`
- Delete tests: `products/tests/product-field-editor-component.spec.ts`
- Delete tests: `products/tests/product-field-workbench.spec.ts`
- Delete tests: `products/tests/product-form-fragment-editor-component.spec.ts`
- Delete tests: `products/tests/product-form-fragment-workbench.spec.ts`

**Interfaces:**

- Produces: a Product Type-only schema store.
- Produces: four Products sidebar items and no forms-only role/capability.

- [ ] **Step 1: Write failing removal tests**

Update navigation and capability tests:

```ts
expect(productsAppConfig.adminWorkspace.sections[0]!.items.map((item) => item.route))
  .toEqual([
    "/admin/products",
    "/admin/products/types",
    "/admin/products/categories",
    "/admin/products/migrations",
  ]);
expect(JSON.stringify(productsAppConfig)).not.toContain("product-forms-manager");
expect(defaultProductsRoleMap).not.toHaveProperty("products:forms:manage");
```

Update the visual-system source test so schema workbenches contain only the
Product Type editor/builder. Assert removed pages and components do not exist.

- [ ] **Step 2: Run the red phase**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/admin-navigation.spec.ts \
  products/tests/capabilities.spec.ts \
  products/tests/product-schema-store.spec.ts \
  products/tests/products-admin-visual-system.spec.ts
```

Expected: FAIL because the old pages, items, state, and capability remain.

- [ ] **Step 3: Simplify store and Product Types page**

The schema store state becomes:

```ts
state: () => ({
  productTypes: [] as ProductTypeDocument[],
  loading: false,
  saving: false,
  deleting: false,
})
```

`loadWorkspace()` only calls `loadProductTypes()`. Remove field, fragment, and
renderer actions/state.

The Product Types page passes only the draft, selected type, saved types, and
save/delete/error state to `ProductTypeEditor`. Change page description to
“Compose core fields into visual categories and sections for immediately
usable product forms.”

- [ ] **Step 4: Simplify navigation, capability, and runtime config**

Remove the two sidebar items and make the Products section administrator-only.
Remove `products:forms:manage` from `ProductsCapability`,
`ProductsRoleMap`, default mapping, configurable mapping, and Type-list route
read checks.

Remove `rendererIds` from `runtimeConfig.products` in `products/nuxt.config.ts`.

- [ ] **Step 5: Delete standalone admin source and obsolete CSS**

Delete the pages, editors, utilities, and tests listed above. Remove CSS
selectors dedicated to type/fragment/field shared lists where they now mention
deleted fragment/field classes; retain Product Type and embedded-field styles.

- [ ] **Step 6: Run the green phase**

Run the same command from Step 2.

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add products/app products/server/utils/capabilities.ts products/nuxt.config.ts \
  products/tests
git diff --cached --check
git commit -m "refactor(products): remove fields and fragments admin"
```

---

### Task 6: Generate embedded Product Types from legacy order migration

**Files:**

- Modify: `products/app/utils/legacy-orders-mapping.ts`
- Modify: `products/server/services/migration-service.ts`
- Modify: `products/tests/legacy-migration.spec.ts`
- Modify: `products/tests/migration-routes.spec.ts`

**Interfaces:**

- Changes: `createLegacyCatalogScaffold(...)` returns one
  `ProductTypeDocument`, not a union array.
- Preserves: deterministic legacy field IDs used by migrated Product values.

- [ ] **Step 1: Write failing migration assertions**

Update `legacy-migration.spec.ts`:

```ts
it("creates one embedded Product Type scaffold", () => {
  const productType = createLegacyCatalogScaffold("kids-store", now);
  expect(productType).toMatchObject({
    _id: "product_type:legacy-kids-store",
    type: "product_type",
    commerceMode: "simple",
    form: { categories: [{ sections: expect.any(Array) }] },
  });
  const fields = flattenProductTypeFields(productType.form);
  expect(fields.map((field) => field.id)).toEqual([
    "legacy-kids-store-description",
    "legacy-kids-store-tags",
    "legacy-kids-store-image",
    "legacy-kids-store-sort-order",
    "legacy-kids-store-featured",
  ]);
  expect(productType).not.toHaveProperty("fragmentIds");
  expect(productType).not.toHaveProperty("definitions");
});
```

Update report expectations so a migration creates one `product_type` and zero
Field/Fragment documents.

- [ ] **Step 2: Run the red phase**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/legacy-migration.spec.ts \
  products/tests/migration-routes.spec.ts
```

Expected: FAIL because the scaffold still creates seven schema documents.

- [ ] **Step 3: Build one embedded legacy form**

Map the five legacy field specs directly to `ProductTypeField` objects:

```ts
const fieldSpecs = [
  ["description", "Description", "textarea", "full"],
  ["tags", "Tags", "multiselect", "half"],
  ["image", "Image", "image", "half"],
  ["sort-order", "Sort order", "number", "half"],
  ["featured", "Featured", "boolean", "half"],
] as const;
```

Place the first three fields in Content and the last two in Merchandising.
Return the Product Type directly. Keep IDs identical so mapped legacy Product
values remain valid.

- [ ] **Step 4: Update migration persistence and comparison**

Persist the returned Product Type as the only scaffold document. Compare
`persistedType.form` with `expectedType.form`. Remove all comparison, count,
and union types for definitions/fragments.

- [ ] **Step 5: Run the green phase**

Run the same command from Step 2.

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add products/app/utils/legacy-orders-mapping.ts \
  products/server/services/migration-service.ts \
  products/tests/legacy-migration.spec.ts products/tests/migration-routes.spec.ts
git diff --cached --check
git commit -m "refactor(products): embed legacy migration fields"
```

---

### Task 7: Update all fixtures, boundaries, and current documentation

**Files:**

- Modify every remaining Products/Orders test that constructs
  `ProductTypeDocument`, including:
  `products/tests/catalog-errors.spec.ts`,
  `products/tests/catalog-routes.spec.ts`,
  `products/tests/commerce-documents.spec.ts`,
  `products/tests/product-inventory-editor.spec.ts`,
  `products/tests/product-type-workbench.spec.ts`,
  `products/tests/server-boundaries.spec.ts`,
  `orders/tests/products-integration.spec.ts`, and every file returned by the
  legacy-property scan below.
- Modify: `products/agents.md`
- Modify: `products/docs/README.md`
- Modify: `products/docs/getting-started-new-app.md`
- Modify: `products/docs/consumer-adoption-checklist.md`
- Modify: `products/docs/superpowers/specs/2026-07-24-embedded-product-type-fields-design.md`
- Create: `products/docs/implementation_results/2026-07-24-embedded-product-type-fields.md`
- Modify: `products/tests/server-boundaries.spec.ts`

**Interfaces:**

- Consumes: shared fixtures from Task 1.
- Produces: a source-level clean-break guard and current consumer guidance.

- [ ] **Step 1: Add a failing clean-break source guard**

Add to `server-boundaries.spec.ts`:

```ts
it("contains no current Products source dependency on removed schema entities", () => {
  const currentSource = [
    ...vueAndTypeScriptFilesBelow("products/app"),
    ...typeScriptFilesBelow("products/server"),
    "products/nuxt.config.ts",
    "products/agents.md",
    "products/docs/README.md",
    "products/docs/getting-started-new-app.md",
    "products/docs/consumer-adoption-checklist.md",
  ].map(source).join("\n");

  for (const removed of [
    "product_field_definition",
    "product_form_fragment",
    "fragmentIds",
    "localLayout",
    "resolvedLayout",
    "products:forms:manage",
    "product-forms-manager",
    "/admin/products/fields",
    "/admin/products/fragments",
    "/api/admin/products/fields",
    "/api/admin/products/fragments",
    "/api/admin/products/renderers",
  ]) {
    expect(currentSource).not.toContain(removed);
  }
});
```

Limit this scan to current source and current guidance; historical specs,
plans, and implementation results intentionally retain history.

- [ ] **Step 2: Run the red phase and inventory remaining legacy references**

Run:

```bash
rg -n "product_field_definition|product_form_fragment|fragmentIds|localLayout|resolvedLayout|definitions|products:forms:manage|product-forms-manager|/products/(fields|fragments)" \
  products/app products/server products/nuxt.config.ts products/agents.md \
  products/docs/README.md products/docs/getting-started-new-app.md \
  products/docs/consumer-adoption-checklist.md products/tests orders/tests
bunx vitest --config vitest.config.ts products/tests/server-boundaries.spec.ts
```

Expected: the scan and test identify every remaining current dependency.

- [ ] **Step 3: Convert remaining fixtures**

Replace hand-built legacy Product Type contracts with
`embeddedProductType({ form: embeddedForm([...]) })`. Do not add compatibility
properties to make old tests pass.

For a Product field use:

```ts
embeddedField("field-material", "text", {
  label: "Material",
  scope: "product",
  public: true,
})
```

For an SKU field use:

```ts
embeddedField("field-size", "select", {
  label: "Size",
  scope: "sku",
  options: [
    { label: "Small", value: "s" },
    { label: "Large", value: "l" },
  ],
})
```

- [ ] **Step 4: Update current layer documentation**

Document the authoring flow as:

```text
Product types → add categories/sections → add core fields → Add/Save type → New product
```

List only Catalog, Product types, Categories, and Migrations. Document
`products:types:manage` as the authoring capability and the clean-break reset
requirement. Remove custom renderer setup.

Update `products/agents.md` conventions and admin surface accordingly.

Mark the approved spec status as `Implemented` only after Task 8 verification.
For now retain `Approved`.

- [ ] **Step 5: Create the implementation-result record**

Create `products/docs/implementation_results/2026-07-24-embedded-product-type-fields.md`
with sections ready to record:

- model and removed surface;
- admin authoring behavior;
- catalog and migration changes;
- test and consumer-build evidence;
- authenticated browser QA;
- clean-break adoption note.

Populate each section with concrete implemented behavior. Leave final numeric
test totals and screenshot paths to Task 8.

- [ ] **Step 6: Run focused boundary verification**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/server-boundaries.spec.ts \
  products/tests/admin-navigation.spec.ts \
  products/tests/capabilities.spec.ts \
  products/tests/consumer-build.spec.ts \
  orders/tests/products-integration.spec.ts
```

Expected: PASS, including the composed consumer build.

- [ ] **Step 7: Commit**

```bash
git add products orders/tests
git diff --cached --check
git commit -m "docs(products): document embedded type authoring"
```

---

### Task 8: Verify the complete clean-break Products workflow

**Files:**

- Modify with final evidence:
  `products/docs/implementation_results/2026-07-24-embedded-product-type-fields.md`
- Modify status:
  `products/docs/superpowers/specs/2026-07-24-embedded-product-type-fields-design.md`

**Interfaces:**

- Verifies every output from Tasks 1–7.
- Produces no persistent QA Product Type or Product data.

- [ ] **Step 1: Run the complete automated suite**

Run:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
```

Expected: every Product and Order test passes, including the composed consumer
Nuxt production build.

- [ ] **Step 2: Run clean-break and source-quality checks**

Run:

```bash
rg -n "product_field_definition|product_form_fragment|fragmentIds|localLayout|resolvedLayout|products:forms:manage|product-forms-manager|/products/(fields|fragments)" \
  products/app products/server products/nuxt.config.ts products/agents.md \
  products/docs/README.md products/docs/getting-started-new-app.md \
  products/docs/consumer-adoption-checklist.md
git diff --check
```

Expected: `rg` returns no matches and `git diff --check` returns no errors.

- [ ] **Step 3: Verify authenticated desktop authoring**

Use an authenticated consumer that composes `products` and `admin_workspace`.
At `1440 x 1000`:

1. Confirm the sidebar contains Catalog, Product types, Categories, and
   Migrations only.
2. Open `/admin/products/types`.
3. Start a new unsaved type.
4. Add one category and two sections.
5. Add all nine core field types.
6. Verify derived types are not separately exposed.
7. Verify SKU forces SKU scope.
8. Add/remove Select and Multi-select options.
9. Move a field between sections and reorder fields.
10. Confirm Add type remains reachable through normal scrolling.
11. Cancel editing and confirm no saved type was created.

Capture:

```text
~/.dev-browser/tmp/products-embedded-type-fields-desktop.png
```

- [ ] **Step 4: Verify mobile authoring**

At `390 x 844`, repeat a Text, Select, and SKU field flow. Verify:

- field controls and Required/Public labels are usable;
- core-type selects use the compact customizable picker;
- section moves and field removal remain reachable;
- document horizontal overflow is zero;
- Cancel removes the local draft.

Capture:

```text
~/.dev-browser/tmp/products-embedded-type-fields-mobile.png
```

- [ ] **Step 5: Finalize documentation**

Record the exact test totals, build result, browser measurements, screenshot
paths, and no-write confirmation in the implementation-result file. Change
the design spec status from `Approved` to `Implemented`.

- [ ] **Step 6: Re-run final verification after documentation**

Run:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
git diff --check
git status --short
```

Expected: all tests pass, no whitespace errors, and only intended Products/
Orders files are modified.

- [ ] **Step 7: Commit**

```bash
git add products orders/tests
git diff --cached --check
git commit -m "refactor(products): simplify product type fields"
```

## Completion criteria

- Product Types own one embedded visual form with core fields.
- No standalone Field/Fragment model, route, page, role, capability, or current
  documentation remains.
- No custom renderer registration/discovery remains.
- Product and SKU validation/rendering/public mapping consume embedded fields.
- Unknown dynamic values remain preserved.
- Legacy order migration creates one embedded Product Type scaffold.
- The admin sidebar contains four Products items.
- Desktop/mobile QA covers the embedded builder without persistent writes.
- Full Products/Orders tests and the composed consumer build pass.
