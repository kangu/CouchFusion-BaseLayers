# Products Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a reusable, schema-driven CouchFusion products layer with simple and variant products, admin form building, categories, inventory reservations, legacy migration, and orders compatibility.

**Architecture:** Store fields, fragments, product types, immutable schema versions, categories, products, SKUs, inventory, reservations, and migrations as separate documents in `${dbLoginPrefix}-products`. Expose typed `#products` services and canonical APIs, integrate editing through `admin_workspace`, then reduce `orders` to an API consumer with temporary compatibility adapters.

**Tech Stack:** Nuxt 3/4 layers, Vue 3, TypeScript, CouchDB, Nitro/H3, Vitest, Vue Test Utils through the existing layer test harness, Bun, and Playwright/dev-browser for consumer verification.

## Global Constraints

- Support Nuxt `^3.12.0 || ^4.0.0` and Vue 3.
- Use the `#products` alias for cross-layer imports.
- Store data in `${dbLoginPrefix}-products`; never hardcode an app database name.
- Read environment configuration from CouchDB `_config` section `cf_env_<app-slug>` when applicable.
- Keep storefront categories separate from form categories and sections.
- Form layout has exactly two visual levels: category → section → ordered field placements.
- Product types compose reusable fragments and type-specific layout.
- Published schema versions are immutable resolved snapshots.
- Stable commerce fields are not dynamic: status, slug, type, categories, SKU code, price, currency, stock, and timestamps.
- Simple products persist exactly one automatically managed default SKU.
- Variant products persist one or more explicitly managed SKUs.
- Dynamic field definitions may use core renderers or trusted renderer IDs registered by consuming apps; CouchDB never stores executable component code.
- Admin pages use `admin-workspace` and enforce server-side capabilities.
- Keep `/api/store/products/**` and `/api/orders/products/**` as temporary compatibility adapters.
- Use TDD for each behavioral change and commit only task-scoped files.
- Do not modify unrelated apps or existing dirty-worktree files.
- The active Git repository is `/Users/radu/Projects/nuxt-apps/layers` on branch `products-layer`; all Git commands run from that repository root.
- Consuming apps are separate Git repositories. This plan produces adoption and migration handoff instructions but does not modify or commit any app repository.
- Persist each completed task result in `layers/products/docs/implementation_results/`.
- New `products/**` files are ordinary tracked files in the layers repository; do not use the parent monorepo Git index.

---

## File map and responsibility boundaries

### Layer foundation

- `layers/products/package.json` — Nuxt layer package contract.
- `layers/products/nuxt.config.ts` — alias, database extension, imports, modules, runtime/app config.
- `layers/products/agents.md` — layer-local operating instructions and public contracts.
- `layers/products/utils/design-documents.ts` — CouchDB views only.
- `layers/products/server/plugins/init.ts` — database/design-document initialization only.
- `layers/products/server/utils/database.ts` — database-name resolution and low-level typed document access.
- `layers/products/app/types/products.ts` — shared document and API types.
- `layers/products/app/types/schema.ts` — field, fragment, layout, and schema types.

### Schema engine

- `layers/products/app/utils/value-validation.ts` — pure dynamic-value validation/coercion.
- `layers/products/app/utils/schema-resolution.ts` — pure fragment/layout resolution.
- `layers/products/app/utils/commerce-mode.ts` — simple/variant transition validation.
- `layers/products/server/services/schema-service.ts` — CouchDB-backed draft and publish orchestration.
- `layers/products/server/api/admin/products/schema/**` — protected field/fragment/type/publish endpoints.

### Catalog and admin UI

- `layers/products/server/services/catalog-service.ts` — product/SKU CRUD and public mapping.
- `layers/products/server/services/category-service.ts` — category CRUD/tree queries.
- `layers/products/server/api/products/**` — canonical public routes.
- `layers/products/server/api/admin/products/**` — protected management routes.
- `layers/products/app/stores/products.ts` — admin catalog state only.
- `layers/products/app/stores/product-schema.ts` — builder/draft state only.
- `layers/products/app/composables/useProductRendererRegistry.ts` — trusted renderer registration/resolution.
- `layers/products/app/components/fields/*` — built-in renderers.
- `layers/products/app/components/builder/*` — schema builder components.
- `layers/products/app/components/editor/*` — product and SKU editors.
- `layers/products/app/pages/admin/products/**` — admin workspace routes.
- `layers/products/utils/register-admin-layout.ts` — admin layout route integration.

### Inventory, migration, and compatibility

- `layers/products/server/services/inventory-service.ts` — reserve/commit/release/reconcile.
- `layers/products/server/services/migration-service.ts` — app-specific legacy migration.
- `layers/products/server/api/admin/products/inventory/**` — protected inventory operations.
- `layers/products/server/api/admin/products/migrations/**` — dry run, execute, retry, report.
- `layers/orders/server/utils/products-client.ts` — typed orders-to-products boundary.
- Existing `layers/orders/server/api/store/products/**` and `layers/orders/server/api/orders/products/**` — compatibility adapters only.

---

### Task 1: Scaffold the layer and typed persistence foundation

**Files:**
- Create: `layers/products/package.json`
- Create: `layers/products/nuxt.config.ts`
- Create: `layers/products/agents.md`
- Create: `layers/products/app/types/products.ts`
- Create: `layers/products/app/types/schema.ts`
- Create: `layers/products/server/utils/database.ts`
- Create: `layers/products/utils/design-documents.ts`
- Create: `layers/products/server/plugins/init.ts`
- Create: `layers/products/tests/database.spec.ts`
- Modify: `layers/vitest.config.ts`

**Interfaces:**
- Produces: `resolveProductsDatabaseName(prefix: unknown): string`
- Produces: `getProductsDatabaseName(): string`
- Produces: `ProductDocument`, `ProductSkuDocument`, `ProductInventoryDocument`, `ProductFieldDefinitionDocument`, `ProductFormFragmentDocument`, `ProductTypeDocument`, and `ProductSchemaVersionDocument`.
- Produces: `productsDesignDocument` with view names used by every later task.

- [ ] **Step 1: Write the failing database-name and document-contract test**

```ts
import { describe, expect, it } from 'vitest'
import { resolveProductsDatabaseName } from '../server/utils/database'

describe('products database foundation', () => {
  it('resolves the per-app database name', () => {
    expect(resolveProductsDatabaseName('ks-')).toBe('ks--products')
  })

  it('rejects a missing prefix', () => {
    expect(() => resolveProductsDatabaseName('')).toThrow('dbLoginPrefix missing')
  })
})
```

- [ ] **Step 2: Add the products alias to the layer Vitest resolver and verify failure**

Add `productsRoot` and these aliases to `layers/vitest.config.ts`:

```ts
const productsRoot = resolveLayerPath('products')

{ find: /^#products\/?$/, replacement: productsRoot },
{ find: /^#products\/(.*)$/, replacement: `${productsRoot}/$1` },
```

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/database.spec.ts`

Expected: FAIL because `server/utils/database.ts` does not exist.

- [ ] **Step 3: Create package and Nuxt layer configuration**

```json
{
  "name": "@my/products",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "exports": { ".": "./nuxt.config.ts" },
  "peerDependencies": { "nuxt": "^3.12.0 || ^4.0.0" }
}
```

```ts
import { fileURLToPath } from 'node:url'

export default defineNuxtConfig({
  extends: ['../database'],
  alias: { '#products': fileURLToPath(new URL('.', import.meta.url)) },
  imports: {
    dirs: [
      fileURLToPath(new URL('./app/composables', import.meta.url)),
      fileURLToPath(new URL('./app/stores', import.meta.url)),
    ],
  },
  typescript: { strict: true },
})
```

- [ ] **Step 4: Define the core document contracts**

Create discriminated interfaces with these exact shared fields:

```ts
export type ProductStatus = 'draft' | 'active' | 'archived'
export type ProductCommerceMode = 'simple' | 'variant'

export interface ProductDocument {
  _id: string
  _rev?: string
  type: 'product'
  productTypeId: string
  schemaVersion: number
  commerceMode: ProductCommerceMode
  name: string
  slug: string
  status: ProductStatus
  categoryIds: string[]
  values: Record<string, unknown>
  legacyAliases?: string[]
  createdAt: string
  updatedAt: string
}

export interface ProductSkuDocument {
  _id: string
  _rev?: string
  type: 'product_sku'
  productId: string
  code: string
  name: string
  status: ProductStatus
  price: number
  currency: string
  isDefault: boolean
  values: Record<string, unknown>
  createdAt: string
  updatedAt: string
}
```

Add the remaining contracts without optional catch-all properties:

```ts
export type ProductFieldScope = 'product' | 'sku' | 'both'
export type ProductFieldValueType = 'string' | 'number' | 'boolean' | 'money' | 'image'

export interface ProductFieldDefinitionDocument {
  _id: string
  _rev?: string
  type: 'product_field_definition'
  id: string
  key: string
  label: string
  description: string
  helpText: string
  rendererId: string
  valueType: ProductFieldValueType
  cardinality: 'one' | 'many'
  scope: ProductFieldScope
  options: Array<{ label: string; value: string | number }>
  defaultValue?: unknown
  required: boolean
  public: boolean
  status: 'active' | 'archived'
  createdAt: string
  updatedAt: string
}

export interface ProductFieldPlacement {
  id: string
  fieldId: string
  scope: 'product' | 'sku'
  required?: boolean
  helpText?: string
  width: 'full' | 'half' | 'third'
  visible: boolean
}

export interface ProductFormSection {
  id: string
  title: string
  description: string
  placements: ProductFieldPlacement[]
}

export interface ProductFormCategory {
  id: string
  title: string
  description: string
  sections: ProductFormSection[]
}

export interface ProductFormLayout { categories: ProductFormCategory[] }

export interface ProductFormFragmentDocument {
  _id: string
  _rev?: string
  type: 'product_form_fragment'
  id: string
  name: string
  slug: string
  status: 'active' | 'archived'
  layout: ProductFormLayout
  createdAt: string
  updatedAt: string
}

export interface ProductTypeDocument {
  _id: string
  _rev?: string
  type: 'product_type'
  id: string
  name: string
  slug: string
  status: 'draft' | 'active' | 'archived'
  commerceMode: ProductCommerceMode
  fragmentIds: string[]
  localLayout: ProductFormLayout
  publishedVersion: number | null
  createdAt: string
  updatedAt: string
}

export interface ProductSchemaVersionDocument {
  _id: string
  _rev?: string
  type: 'product_schema_version'
  productTypeId: string
  version: number
  commerceMode: ProductCommerceMode
  layout: ProductFormLayout
  definitions: Record<string, Omit<ProductFieldDefinitionDocument, '_id' | '_rev'>>
  publishedBy: string
  publishedAt: string
}

export interface ProductCategoryDocument {
  _id: string
  _rev?: string
  type: 'product_category'
  id: string
  parentId: string | null
  name: string
  slug: string
  description: string
  image: string
  visible: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface ProductInventoryDocument {
  _id: string
  _rev?: string
  type: 'product_inventory'
  skuId: string
  available: number
  reserved: number
  updatedAt: string
}

export interface ProductStockReservationDocument {
  _id: string
  _rev?: string
  type: 'product_stock_reservation'
  idempotencyKey: string
  state: 'pending' | 'committed' | 'released' | 'expired'
  items: Array<{ skuId: string; quantity: number }>
  orderId?: string
  expiresAt: string
  createdAt: string
  updatedAt: string
}
```

- [ ] **Step 5: Implement database naming, design views, and startup initialization**

```ts
import { createError } from 'h3'

export const resolveProductsDatabaseName = (prefix: unknown): string => {
  if (typeof prefix !== 'string' || !prefix.trim()) {
    throw createError({ statusCode: 500, statusMessage: 'Server configuration error: dbLoginPrefix missing' })
  }
  return `${prefix}-products`
}

export const getProductsDatabaseName = (): string =>
  resolveProductsDatabaseName(useRuntimeConfig().dbLoginPrefix)
```

Define CouchDB views for products by status/type/slug/category/updated time; SKUs by product/code/status; categories by parent/order; schema entities by type/status; migrations by state; and reservations by state/expiry. Initialize them through `initializeDatabase` in `server/plugins/init.ts`.

- [ ] **Step 6: Run the foundation test**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/database.spec.ts`

Expected: PASS, 2 tests.

- [ ] **Step 7: Document and commit the foundation**

Create `layers/products/docs/implementation_results/2026-07-19-products-foundation.md` with scope, files, test output, and remaining phase boundaries.

```bash
git add products vitest.config.ts
git commit -m "feat(products): scaffold product persistence foundation"
```

---

### Task 2: Implement dynamic value validation and renderer contracts

**Files:**
- Create: `layers/products/app/utils/value-validation.ts`
- Create: `layers/products/app/composables/useProductRendererRegistry.ts`
- Create: `layers/products/app/components/fields/ProductTextField.vue`
- Create: `layers/products/app/components/fields/ProductTextareaField.vue`
- Create: `layers/products/app/components/fields/ProductNumberField.vue`
- Create: `layers/products/app/components/fields/ProductBooleanField.vue`
- Create: `layers/products/app/components/fields/ProductSelectField.vue`
- Create: `layers/products/app/components/fields/ProductMultiselectField.vue`
- Create: `layers/products/app/components/fields/ProductMoneyField.vue`
- Create: `layers/products/app/components/fields/ProductImageField.vue`
- Create: `layers/products/app/components/fields/ProductSkuCodeField.vue`
- Create: `layers/products/tests/value-validation.spec.ts`
- Create: `layers/products/tests/renderer-registry.spec.ts`

**Interfaces:**
- Consumes: `ProductFieldDefinitionDocument` from Task 1.
- Produces: `validateDynamicValues(definitions, values, scope): ProductValidationResult`.
- Produces: `registerProductRenderer(id, component)` and `resolveProductRenderer(id)`.

- [ ] **Step 1: Write failing validation tests**

```ts
it('returns field-addressable issues and preserves unknown values', () => {
  const result = validateDynamicValues([requiredNumberField], {
    [requiredNumberField.id]: 'abc',
    retiredField: 'keep me',
  }, 'product')

  expect(result.valid).toBe(false)
  expect(result.issues[0]).toMatchObject({ fieldId: requiredNumberField.id, code: 'INVALID_FIELD_VALUE' })
  expect(result.unknownValues).toEqual({ retiredField: 'keep me' })
})
```

Cover required, default, scalar/list cardinality, options, money, product/SKU scope, and private/public metadata.

- [ ] **Step 2: Run validation tests to verify failure**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/value-validation.spec.ts`

Expected: FAIL with missing module/export.

- [ ] **Step 3: Implement validation as pure functions**

```ts
export interface ProductValidationIssue {
  fieldId: string
  code: 'REQUIRED' | 'INVALID_FIELD_VALUE' | 'INVALID_SCOPE' | 'INVALID_OPTION'
  message: string
}

export interface ProductValidationResult {
  valid: boolean
  normalizedValues: Record<string, unknown>
  unknownValues: Record<string, unknown>
  issues: ProductValidationIssue[]
}
```

Normalize only values whose definitions pass validation. Keep unknown values separate and never delete them.

- [ ] **Step 4: Write renderer-registry tests and verify failure**

```ts
it('resolves bundled and app-registered renderers by stable id', () => {
  registerProductRenderer('app:dimension', FakeDimensionField)
  expect(resolveProductRenderer('core:text')).toBeTruthy()
  expect(resolveProductRenderer('app:dimension')).toBe(FakeDimensionField)
  expect(() => resolveProductRenderer('missing')).toThrow('Renderer missing is not registered')
})
```

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/renderer-registry.spec.ts`

Expected: FAIL with missing registry.

- [ ] **Step 5: Implement the trusted registry and thin controlled renderers**

```ts
const renderers = new Map<string, Component>()

export const registerProductRenderer = (id: string, component: Component): void => {
  if (!id.trim()) throw new Error('Renderer id is required')
  renderers.set(id, component)
}

export const resolveProductRenderer = (id: string): Component => {
  const renderer = renderers.get(id)
  if (!renderer) throw new Error(`Renderer ${id} is not registered`)
  return renderer
}
```

Each bundled component accepts `modelValue`, `definition`, and `disabled`, and emits `update:modelValue`. The image renderer edits URL and transform metadata; it calls ImageKit upload only when an injected uploader is registered.

- [ ] **Step 6: Run Task 2 tests and commit**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/value-validation.spec.ts layers/products/tests/renderer-registry.spec.ts`

Expected: PASS.

```bash
git add products
git commit -m "feat(products): add typed fields and renderer registry"
```

---

### Task 3: Implement fragment resolution and immutable schema publication

**Files:**
- Create: `layers/products/app/utils/schema-resolution.ts`
- Create: `layers/products/app/utils/commerce-mode.ts`
- Create: `layers/products/server/services/schema-service.ts`
- Create: `layers/products/server/utils/capabilities.ts`
- Create: `layers/products/server/api/admin/products/schema/fields/index.get.ts`
- Create: `layers/products/server/api/admin/products/schema/fields/index.post.ts`
- Create: `layers/products/server/api/admin/products/schema/fragments/index.get.ts`
- Create: `layers/products/server/api/admin/products/schema/fragments/index.post.ts`
- Create: `layers/products/server/api/admin/products/schema/types/index.get.ts`
- Create: `layers/products/server/api/admin/products/schema/types/index.post.ts`
- Create: `layers/products/server/api/admin/products/schema/types/[id].put.ts`
- Create: `layers/products/server/api/admin/products/schema/types/[id]/publish.post.ts`
- Create: `layers/products/tests/schema-resolution.spec.ts`
- Create: `layers/products/tests/schema-publication.spec.ts`
- Create: `layers/products/tests/capabilities.spec.ts`

**Interfaces:**
- Consumes: schema document contracts and renderer registry IDs.
- Produces: `resolveProductSchema(input): ResolvedProductSchema`.
- Produces: `publishProductSchema(typeId, expectedRevision, actor): Promise<ProductSchemaVersionDocument>`.
- Produces: `assertProductsCapability(event, capability)`.

- [ ] **Step 1: Write failing schema-resolution tests**

```ts
it('resolves fragments before local layout and rejects duplicate placement', () => {
  expect(resolveProductSchema({ type, fragments, definitions }).layout.categories[0].id).toBe('core')
  expect(() => resolveProductSchema({ type: duplicateType, fragments, definitions }))
    .toThrow('Field field:name is placed more than once')
})
```

Also test missing references, recursive composition, renderer absence, scope mismatch, empty section IDs, and deterministic ordering.

- [ ] **Step 2: Run resolution tests to verify failure**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/schema-resolution.spec.ts`

Expected: FAIL with missing module.

- [ ] **Step 3: Implement deterministic resolution**

```ts
export interface ResolvedProductSchema {
  productTypeId: string
  commerceMode: 'simple' | 'variant'
  layout: ProductFormLayout
  definitions: Record<string, ProductFieldDefinitionSnapshot>
}

export const resolveProductSchema = (input: ResolveProductSchemaInput): ResolvedProductSchema => {
  const placements = [...input.fragments.flatMap(fragment => fragment.layout.categories), ...input.type.localLayout.categories]
  assertUniqueCategoryAndSectionIds(placements)
  assertValidFieldPlacements(placements, input.definitions)
  return buildResolvedSnapshot(input.type, placements, input.definitions)
}
```

- [ ] **Step 4: Write publication and capability tests**

Mock `getDocument`/`putDocument` and assert publication writes the immutable snapshot before updating the type pointer, rejects a stale `_rev`, and requires `products:schema:publish`.

```ts
expect(writes.map(item => item.type)).toEqual(['product_schema_version', 'product_type'])
expect(() => assertCapability(['catalog-editor'], 'products:schema:publish', roleMap))
  .toThrow('Not found')
```

- [ ] **Step 5: Implement capability resolution and publication service**

```ts
export type ProductsCapability =
  | 'products:catalog:view' | 'products:catalog:edit' | 'products:inventory:edit'
  | 'products:schema:edit' | 'products:schema:publish'
  | 'products:categories:manage' | 'products:migrations:admin'

export const defaultProductsRoleMap: Record<ProductsCapability, string[]> = {
  'products:catalog:view': ['admin'],
  'products:catalog:edit': ['admin'],
  'products:inventory:edit': ['admin'],
  'products:schema:edit': ['admin'],
  'products:schema:publish': ['admin'],
  'products:categories:manage': ['admin'],
  'products:migrations:admin': ['admin'],
}
```

The service loads the draft type, fragments, and definitions; resolves them; writes `product_schema_version:<type-id>:<next-version>`; then updates `publishedVersion` using the supplied revision.

- [ ] **Step 6: Add thin protected endpoints**

Handlers must call `assertProductsCapability`, parse the request body, delegate to the service, and return `{ data, issues: [] }`. No handler duplicates validation or CouchDB access.

- [ ] **Step 7: Run Task 3 tests and commit**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/schema-resolution.spec.ts layers/products/tests/schema-publication.spec.ts layers/products/tests/capabilities.spec.ts`

Expected: PASS.

```bash
git add products
git commit -m "feat(products): publish composable product schemas"
```

---

### Task 4: Implement simple and variant catalog services and canonical APIs

**Files:**
- Create: `layers/products/server/services/catalog-service.ts`
- Create: `layers/products/app/utils/commerce-documents.ts`
- Create: `layers/products/server/api/products/index.get.ts`
- Create: `layers/products/server/api/products/[slug].get.ts`
- Create: `layers/products/server/api/admin/products/index.get.ts`
- Create: `layers/products/server/api/admin/products/index.post.ts`
- Create: `layers/products/server/api/admin/products/[id].get.ts`
- Create: `layers/products/server/api/admin/products/[id].put.ts`
- Create: `layers/products/server/api/admin/products/[id].delete.ts`
- Create: `layers/products/server/api/admin/products/[id]/skus/index.post.ts`
- Create: `layers/products/server/api/admin/products/[id]/skus/[skuId].put.ts`
- Create: `layers/products/tests/commerce-documents.spec.ts`
- Create: `layers/products/tests/catalog-service.spec.ts`
- Create: `layers/products/tests/public-mapping.spec.ts`

**Interfaces:**
- Consumes: published schema resolution and dynamic validation.
- Produces: `saveProduct(input, expectedRevision, actor): Promise<ProductAggregate>`.
- Produces: `getPublicProductBySlug(slug): Promise<PublicProductAggregate | null>`.
- Produces: `listPublicProducts(cursor, limit, filters): Promise<PaginatedProducts>`.

- [ ] **Step 1: Write failing commerce-mode tests**

```ts
it('creates one default SKU for a simple product', () => {
  const aggregate = buildProductAggregate(simpleInput, simpleSchema, now)
  expect(aggregate.skus).toHaveLength(1)
  expect(aggregate.skus[0]).toMatchObject({ isDefault: true, productId: aggregate.product._id })
})

it('requires explicit SKUs for a variant product', () => {
  expect(() => buildProductAggregate(variantInputWithoutSkus, variantSchema, now))
    .toThrow('Variant products require at least one SKU')
})
```

- [ ] **Step 2: Run commerce tests to verify failure**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/commerce-documents.spec.ts`

Expected: FAIL with missing builder.

- [ ] **Step 3: Implement aggregate construction and mode transition guards**

```ts
export interface ProductAggregate {
  product: ProductDocument
  skus: ProductSkuDocument[]
}

export const assertCommerceModeTransition = (
  from: ProductCommerceMode,
  to: ProductCommerceMode,
  skuCount: number,
): void => {
  if (from === 'variant' && to === 'simple' && skuCount !== 1) {
    throw new Error('Variant to simple requires exactly one SKU or an explicit merge migration')
  }
}
```

For simple inputs, merge inline SKU fields into the existing/default SKU and enforce exactly one `isDefault` SKU.

- [ ] **Step 4: Write service and public-mapping tests**

Assert revision-safe writes, slug uniqueness, archived-product exclusion, private-field exclusion, normalized `skus`, and `defaultSku` for simple products.

```ts
expect(publicProduct).toMatchObject({ commerceMode: 'simple', defaultSku: { code: 'BRACELET' } })
expect(publicProduct.values).not.toHaveProperty(privateField.id)
```

- [ ] **Step 5: Implement catalog service and thin APIs**

`saveProduct` loads the current published schema, validates product and SKU values, checks slug/SKU-code uniqueness through views, preserves unknown values, and writes the aggregate with `bulkDocs`. Public routes use view pagination and never expose drafts, archived SKUs, revisions, private fields, or migration metadata.

- [ ] **Step 6: Run Task 4 tests and commit**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/commerce-documents.spec.ts layers/products/tests/catalog-service.spec.ts layers/products/tests/public-mapping.spec.ts`

Expected: PASS.

```bash
git add products
git commit -m "feat(products): add simple and variant catalog APIs"
```

---

### Task 5: Implement hierarchical storefront categories

**Files:**
- Create: `layers/products/server/services/category-service.ts`
- Create: `layers/products/app/utils/category-tree.ts`
- Create: `layers/products/server/api/products/categories/index.get.ts`
- Create: `layers/products/server/api/products/categories/[slug].get.ts`
- Create: `layers/products/server/api/admin/products/categories/index.get.ts`
- Create: `layers/products/server/api/admin/products/categories/index.post.ts`
- Create: `layers/products/server/api/admin/products/categories/[id].put.ts`
- Create: `layers/products/server/api/admin/products/categories/[id].delete.ts`
- Create: `layers/products/tests/category-tree.spec.ts`
- Create: `layers/products/tests/category-service.spec.ts`

**Interfaces:**
- Produces: `buildProductCategoryTree(documents): ProductCategoryNode[]`.
- Produces: CRUD that forbids cycles, duplicate sibling slugs, and deletion with children or assigned products.

- [ ] **Step 1: Write failing tree and validation tests**

```ts
it('orders siblings and rejects parent cycles', () => {
  expect(buildProductCategoryTree([child, root])[0].children[0].id).toBe(child.id)
  expect(() => assertValidCategoryParent(root.id, child.id, [root, child]))
    .toThrow('Category hierarchy cannot contain a cycle')
})
```

- [ ] **Step 2: Run tests to verify failure**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/category-tree.spec.ts layers/products/tests/category-service.spec.ts`

Expected: FAIL.

- [ ] **Step 3: Implement pure tree functions, service rules, and APIs**

```ts
export interface ProductCategoryNode extends ProductCategoryDocument {
  children: ProductCategoryNode[]
}

export const buildProductCategoryTree = (documents: ProductCategoryDocument[]): ProductCategoryNode[] => {
  const nodes = new Map(documents.map(document => [document.id, { ...document, children: [] }]))
  const roots: ProductCategoryNode[] = []
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return sortCategoryNodes(roots)
}
```

- [ ] **Step 4: Run tests and commit**

Expected: PASS.

```bash
git add products
git commit -m "feat(products): add storefront category hierarchy"
```

---

### Task 6: Integrate the complete editing experience into admin_workspace

**Files:**
- Modify: `layers/products/nuxt.config.ts`
- Create: `layers/products/utils/register-admin-layout.ts`
- Create: `layers/products/app/stores/products.ts`
- Create: `layers/products/app/stores/product-schema.ts`
- Create: `layers/products/app/components/builder/ProductFormBuilder.vue`
- Create: `layers/products/app/components/builder/ProductFormCategory.vue`
- Create: `layers/products/app/components/builder/ProductFormSection.vue`
- Create: `layers/products/app/components/builder/ProductFieldPlacement.vue`
- Create: `layers/products/app/components/builder/ProductSchemaDiff.vue`
- Create: `layers/products/app/components/editor/ProductDynamicField.vue`
- Create: `layers/products/app/components/editor/ProductEditor.vue`
- Create: `layers/products/app/components/editor/ProductSkuEditor.vue`
- Create: `layers/products/app/components/editor/ProductCategoryPicker.vue`
- Create: `layers/products/app/pages/admin/products/index.vue`
- Create: `layers/products/app/pages/admin/products/new.vue`
- Create: `layers/products/app/pages/admin/products/[id].vue`
- Create: `layers/products/app/pages/admin/products/types.vue`
- Create: `layers/products/app/pages/admin/products/fragments.vue`
- Create: `layers/products/app/pages/admin/products/fields.vue`
- Create: `layers/products/app/pages/admin/products/categories.vue`
- Create: `layers/products/app/pages/admin/products/migrations.vue`
- Create: `layers/products/tests/admin-navigation.spec.ts`
- Create: `layers/products/tests/product-editor.spec.ts`
- Create: `layers/products/tests/form-builder.spec.ts`
- Create: `layers/products/tests/fixtures/consumer/nuxt.config.ts`
- Create: `layers/products/tests/fixtures/consumer/package.json`

**Interfaces:**
- Consumes: canonical admin APIs and renderer registry.
- Produces: all approved `/admin/products/**` routes using `admin-workspace`.

- [ ] **Step 1: Write failing navigation/layout test**

```ts
it('registers a role-aware Products admin section', () => {
  expect(productsAppConfig.adminWorkspace.sections[0]).toMatchObject({
    id: 'products',
    requiresRoles: ['admin'],
  })
  expect(productsAppConfig.adminWorkspace.sections[0].items.map(item => item.route))
    .toContain('/admin/products')
})
```

- [ ] **Step 2: Implement admin config and route-layout module**

Add a `Products` section with Catalog, Product types, Form fragments, Fields, Categories, and Migrations items. `register-admin-layout.ts` applies the configured `adminWorkspace.layout` or `admin-workspace` to product-layer `/admin/products` pages.

```ts
appConfig: {
  adminWorkspace: {
    sections: [{
      id: 'products', title: 'Products', requiresRoles: ['admin'],
      items: [
        { label: 'Catalog', route: '/admin/products', icon: 'mdi:package-variant-closed', requiresRoles: ['admin'] },
        { label: 'Product types', route: '/admin/products/types', icon: 'mdi:form-select', requiresRoles: ['admin'] },
      ],
    }],
  },
}
```

- [ ] **Step 3: Write failing editor tests for both commerce modes**

Mount `ProductEditor` with a resolved schema and assert a simple product renders SKU fields inline while a variant product renders the SKU editor/table.

```ts
expect(simpleWrapper.find('[data-testid="simple-sku-fields"]').exists()).toBe(true)
expect(variantWrapper.find('[data-testid="variant-sku-editor"]').exists()).toBe(true)
```

- [ ] **Step 4: Implement focused stores and dynamic editor**

`products.ts` handles catalog pagination and aggregate save state. `product-schema.ts` handles definitions, fragments, type drafts, preview, validation, diff, and publish state. Do not combine them into one Indux-style monolithic store.

```vue
<component
  :is="resolveProductRenderer(definition.rendererId)"
  :model-value="modelValue"
  :definition="definition"
  :disabled="disabled"
  @update:model-value="$emit('update:modelValue', $event)"
/>
```

- [ ] **Step 5: Write failing builder tests**

Assert category → section → placement organization, cross-section movement, duplicate prevention, fragment insertion, and draft-only mutation.

```ts
await wrapper.get('[data-testid="add-category"]').trigger('click')
await wrapper.get('[data-testid="add-section-category-1"]').trigger('click')
expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0].categories[0].sections).toHaveLength(1)
```

- [ ] **Step 6: Implement the form builder and pages**

Use native HTML drag events or the repository's existing sortable utility only if it can be imported without app coupling. Every mutating control edits the local draft, displays field-addressable validation, and calls explicit Save/Preview/Publish operations. Pages define:

```ts
definePageMeta({ layout: 'admin-workspace', middleware: ['auth', 'role-auth'], authAllowedRoles: ['admin'] })
```

Server capabilities remain authoritative even when the default page middleware uses `admin`.

- [ ] **Step 7: Run component tests and integration-fixture build**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/admin-navigation.spec.ts layers/products/tests/product-editor.spec.ts layers/products/tests/form-builder.spec.ts`

Expected: PASS.

Create a minimal fixture app whose `nuxt.config.ts` extends `../../../../admin_workspace`, `../../../../auth`, and `../../../..`, then run: `bunx nuxt build --cwd layers/products/tests/fixtures/consumer`

Expected: Nuxt build exits 0 without changing a consuming app repository.

- [ ] **Step 8: Commit admin integration**

```bash
git add products
git commit -m "feat(products): embed catalog editing in admin workspace"
```

---

### Task 7: Implement revision-safe inventory reservations

**Files:**
- Create: `layers/products/server/services/inventory-service.ts`
- Create: `layers/products/server/api/admin/products/inventory/[skuId].put.ts`
- Create: `layers/products/server/api/admin/products/inventory/reconcile.post.ts`
- Create: `layers/products/tests/inventory-service.spec.ts`

**Interfaces:**
- Produces: `reserveStock(request): Promise<ProductStockReservationDocument>`.
- Produces: `commitStockReservation(id, orderId): Promise<void>`.
- Produces: `releaseStockReservation(id, reason): Promise<void>`.
- Produces: `reconcileExpiredReservations(now): Promise<number>`.

- [ ] **Step 1: Write failing idempotency and conflict tests**

```ts
it('returns the same pending reservation for the same idempotency key', async () => {
  const first = await reserveStock(request)
  const second = await reserveStock(request)
  expect(second._id).toBe(first._id)
  expect(inventory.available).toBe(8)
  expect(inventory.reserved).toBe(2)
})
```

Also test insufficient stock, bounded `_rev` retries, commit, release, and expiry reconciliation.

- [ ] **Step 2: Run test to verify failure**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/inventory-service.spec.ts`

Expected: FAIL.

- [ ] **Step 3: Implement the reservation state machine**

```ts
export type StockReservationState = 'pending' | 'committed' | 'released' | 'expired'

export interface ReserveStockRequest {
  idempotencyKey: string
  items: Array<{ skuId: string; quantity: number }>
  expiresAt: string
}
```

Use deterministic reservation IDs derived from the idempotency key, sort SKU IDs before updates, retry document conflicts at most three times, and compensate already-updated inventory documents if a later SKU update fails.

- [ ] **Step 4: Run tests and commit**

Expected: PASS.

```bash
git add products
git commit -m "feat(products): add idempotent stock reservations"
```

---

### Task 8: Implement app-specific legacy migration

**Files:**
- Create: `layers/products/server/services/migration-service.ts`
- Create: `layers/products/app/utils/legacy-orders-mapping.ts`
- Create: `layers/products/server/api/admin/products/migrations/discover.post.ts`
- Create: `layers/products/server/api/admin/products/migrations/dry-run.post.ts`
- Create: `layers/products/server/api/admin/products/migrations/execute.post.ts`
- Create: `layers/products/server/api/admin/products/migrations/[id].get.ts`
- Create: `layers/products/server/api/admin/products/migrations/[id]/retry.post.ts`
- Create: `layers/products/tests/fixtures/legacy-orders-products.ts`
- Create: `layers/products/tests/legacy-migration.spec.ts`

**Interfaces:**
- Produces: `discoverLegacyProducts(appSlug, sourceDatabase): Promise<MigrationDiscovery>`.
- Produces: `dryRunLegacyMigration(input): Promise<MigrationReport>`.
- Produces: `executeLegacyMigration(jobId): Promise<MigrationReport>`.

- [ ] **Step 1: Write failing migration tests**

```ts
it('creates one app type, one fragment, one product, and one default SKU per legacy product', async () => {
  const report = await executeFixtureMigration('kids-store', legacyProducts)
  expect(report.createdByType).toMatchObject({ product_type: 1, product_form_fragment: 1, product: 2, product_sku: 2 })
  expect(report.stockParity).toBe(true)
})

it('is idempotent when resumed or rerun', async () => {
  await executeFixtureMigration('kids-store', legacyProducts)
  const second = await executeFixtureMigration('kids-store', legacyProducts)
  expect(second.created).toBe(0)
  expect(second.skipped).toBeGreaterThan(0)
})
```

- [ ] **Step 2: Run tests to verify failure**

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/legacy-migration.spec.ts`

Expected: FAIL.

- [ ] **Step 3: Implement deterministic legacy mapping**

```ts
export const legacyProductId = (legacyId: string): string => `product:legacy:${encodeURIComponent(legacyId)}`
export const legacyDefaultSkuId = (legacyId: string): string => `product_sku:legacy:${encodeURIComponent(legacyId)}:default`
```

Generate an app-named simple product type and app-specific fragment, map current fields, preserve aliases, create inventory from legacy stock, and checkpoint the migration cursor after every bounded batch.

- [ ] **Step 4: Implement protected migration APIs and admin page wiring**

All routes require `products:migrations:admin`. Dry run writes no catalog documents. Execute requires the dry-run source revision/count signature so a changed source must be reviewed again.

- [ ] **Step 5: Run tests and commit**

Expected: PASS including partial failure/resume, duplicate slug aliasing, archived state, and count/value/stock parity.

```bash
git add products
git commit -m "feat(products): migrate legacy order catalogs"
```

---

### Task 9: Convert orders to the products service and compatibility adapters

**Files:**
- Create: `layers/orders/server/utils/products-client.ts`
- Modify: `layers/orders/server/api/orders/cash-on-delivery.post.ts`
- Modify: `layers/orders/server/utils/catalog.ts`
- Modify: `layers/orders/server/api/store/products/index.get.ts`
- Modify: `layers/orders/server/api/store/products/[slug].get.ts`
- Modify: `layers/orders/server/api/orders/products/index.get.ts`
- Modify: `layers/orders/server/api/orders/products/index.post.ts`
- Modify: `layers/orders/server/api/orders/products/[id].put.ts`
- Modify: `layers/orders/server/api/orders/products/[id].delete.ts`
- Modify: `layers/orders/utils/design-documents.ts`
- Modify: `layers/orders/server/plugins/init.ts`
- Modify: `layers/orders/nuxt.config.ts`
- Modify: `layers/orders/tests/catalog.spec.ts`
- Create: `layers/orders/tests/products-client.spec.ts`
- Create: `layers/orders/tests/product-compatibility.spec.ts`
- Update: `layers/orders/agents.md`
- Add: `layers/orders/docs/implementation_results/2026-07-19-products-layer-extraction.md`

**Interfaces:**
- Consumes: `#products/server/services/catalog-service` and `inventory-service`.
- Produces: unchanged cash-on-delivery order-line snapshots and legacy HTTP response shapes.

- [ ] **Step 1: Write failing typed-client and adapter tests**

```ts
it('reserves stock and snapshots SKU data before returning the order', async () => {
  const result = await buildCashOnDeliveryPurchase(input, productsClient)
  expect(productsClient.reserveStock).toHaveBeenCalledOnce()
  expect(result.purchase.items[0]).toMatchObject({ skuId: 'product_sku:1', unitPrice: 45, currency: 'RON' })
})
```

Assert compatibility endpoints call the client, return legacy fields, and include `Deprecation: true` plus a canonical `Link` header.

- [ ] **Step 2: Run orders tests to verify failure**

Run: `bunx vitest --config layers/vitest.config.ts layers/orders/tests/catalog.spec.ts layers/orders/tests/products-client.spec.ts layers/orders/tests/product-compatibility.spec.ts`

Expected: FAIL because the typed client does not exist.

- [ ] **Step 3: Implement the orders-to-products boundary**

```ts
export interface OrdersProductsClient {
  resolvePurchasableSkus(items: CheckoutItemInput[]): Promise<ResolvedCheckoutSku[]>
  reserveStock(request: ReserveStockRequest): Promise<ProductStockReservationDocument>
  commitStockReservation(id: string, orderId: string): Promise<void>
  releaseStockReservation(id: string, reason: string): Promise<void>
}
```

Cash-on-delivery uses a request-derived idempotency key, reserves, writes the purchase, commits on success, and releases on failure. Order lines snapshot SKU ID/code, product ID/slug/name, quantity, unit price, total, and currency.

- [ ] **Step 4: Replace persistence routes with compatibility adapters**

Remove product views from `_design/orders` only after compatibility handlers delegate to products. Keep route files but remove every direct call to the orders database for product documents.

- [ ] **Step 5: Run orders and products contract tests**

Run: `bunx vitest --config layers/vitest.config.ts layers/orders/tests layers/products/tests`

Expected: PASS.

- [ ] **Step 6: Commit the extraction**

```bash
git add orders
git commit -m "refactor(orders): consume products layer contracts"
```

---

### Task 10: Layer verification, integration fixture, and consumer-repository handoff

**Files:**
- Update: `layers/products/agents.md`
- Create: `layers/products/docs/README.md`
- Create: `layers/products/docs/consumer-adoption-checklist.md`
- Create: `layers/products/docs/implementation_results/2026-07-19-products-layer-complete.md`
- Modify: `layers/products/tests/fixtures/consumer/nuxt.config.ts`
- Create: `layers/products/tests/consumer-build.spec.ts`

**Interfaces:**
- Consumes: completed products and orders layers.
- Produces: verified layer composition plus an exact handoff checklist for each separate app repository.

- [ ] **Step 1: Verify the integration fixture composes the layers in dependency order**

```ts
export default defineNuxtConfig({
  extends: [
    '../../../../admin_workspace',
    '../../../../auth',
    '../../../..',
    '../../../../orders',
    '../../../../database',
  ],
  runtimeConfig: { dbLoginPrefix: 'products-fixture-' },
})
```

Run: `bunx nuxt build --cwd layers/products/tests/fixtures/consumer`

Expected: exit 0.

- [ ] **Step 2: Run the full layer test suite**

Run: `bunx vitest --config layers/vitest.config.ts layers/products layers/orders`

Expected: all tests pass with no unhandled rejection.

- [ ] **Step 3: Add a build-contract test**

```ts
it('ships every approved admin page and canonical route', () => {
  expect(adminPageFiles).toEqual(expect.arrayContaining([
    'index.vue', 'new.vue', '[id].vue', 'types.vue', 'fragments.vue',
    'fields.vue', 'categories.vue', 'migrations.vue',
  ]))
  expect(canonicalRouteFiles).toEqual(expect.arrayContaining(['index.get.ts', '[slug].get.ts']))
})
```

Run: `bunx vitest --config layers/vitest.config.ts layers/products/tests/consumer-build.spec.ts`

Expected: PASS.

- [ ] **Step 4: Write the separate-repository adoption checklist**

For each consuming app repository, require this sequence:

1. Create an app-specific feature branch.
2. Add the checked-out `products` layer before `orders` in `nuxt.config.ts`.
3. Build the app.
4. Authenticate through `POST /api/login-with-password`.
5. Verify Products navigation and all admin pages.
6. Run migration discovery and dry run.
7. Review the generated app-specific simple product type and fragment.
8. Execute migration.
9. Verify count, slug, status, price, stock, and public response parity.
10. Place and retry a test checkout to prove stock idempotency.
11. Persist the app's implementation result and commit in that app repository.

The checklist must name the six current consumers: `bitvocation`, `forest-cabin`, `kangu`, `kids-store`, `nuxt-app-starter`, and `tulin-delivery`. It must explicitly prohibit batch writes across repositories.

- [ ] **Step 5: Final documentation and verification**

Document setup, `_config`, role mapping, renderer registration, canonical APIs, compatibility lifecycle, schema publication, simple/variant behavior, migration recovery, and test commands in `layers/products/docs/README.md` and `agents.md`.

Run:

```bash
bunx vitest --config layers/vitest.config.ts layers/products layers/orders
bunx nuxt build --cwd layers/products/tests/fixtures/consumer
git diff --check
```

Expected: all commands exit 0.

- [ ] **Step 6: Commit the verified layer handoff**

```bash
git add products orders
git commit -m "feat(products): complete schema-driven catalog layer"
```

---

## Review checkpoints

- After Task 1: foundation and document contracts.
- After Task 3: schema model, resolution, permissions, and publication.
- After Task 6: complete admin builder/editor UX in the pilot app.
- After Task 7: reservation correctness and recovery.
- After Task 9: orders extraction and compatibility contracts.
- After Task 10: integration-fixture evidence and per-repository adoption checklist.

## Execution order

Tasks 1–3 are strictly sequential. Tasks 4 and 5 may proceed independently after Task 3. Task 6 requires Tasks 2–5. Task 7 requires Task 4. Task 8 requires Tasks 3–5 and 7. Task 9 requires Tasks 4, 7, and 8. Task 10 requires all prior tasks.
