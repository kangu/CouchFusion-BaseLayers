# Product Type Save Actions and ID Conflicts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add bottom Save type actions to long Product Type forms and prevent hidden legacy documents from surfacing as raw CouchDB creation conflicts.

**Architecture:** Page components continue to own persistence while a small reusable action component renders identical top/bottom controls. New drafts receive an explicit opaque browser-generated identity. The Product Type admin service treats every occupied exact document ID as reserved, and existing catalog error normalization maps Product Type domain conflicts to HTTP 409.

**Tech Stack:** Nuxt 3/4 layer, Vue 3, TypeScript, Pinia, H3, CouchDB, Vitest, Vue Test Utils.

## Global Constraints

- Continue directly on `products-layer`.
- Keep old-shape Product Types unsupported; do not add conversion or fallback readers.
- Preserve current revision-aware updates and immediate-public Product Types.
- Keep bottom actions in normal document flow; do not make them sticky.
- Persist the completed result in `products/docs/implementation_results/`.

---

### Task 1: Collision-safe new draft identities

**Files:**
- Modify: `products/tests/product-type-editor.spec.ts`
- Modify: `products/app/utils/product-type-editor.ts`
- Modify: `products/app/pages/admin/products/types/new.vue`

**Interfaces:**
- Produces: `createProductTypeDraft(id: string, sequence?: number): ProductTypeDocument`.
- The page supplies `crypto.randomUUID()` as the immutable identity.

- [ ] **Step 1: Write the failing utility and page contract tests**

Assert that:

```ts
createProductTypeDraft("9c8f", 1)
```

creates `_id: "product_type:9c8f"` and `id: "9c8f"` while retaining the
default name and slug `Product type 1` / `product-type-1`. Assert the new page
uses `crypto.randomUUID()` for identity. The visible saved-type sequence may
still supply the human-readable default name.

- [ ] **Step 2: Run tests and verify RED**

```bash
bunx vitest --config vitest.config.ts products/tests/product-type-editor.spec.ts products/tests/product-type-admin-pages.spec.ts
```

Expected: FAIL because the helper accepts only a sequence and the page uses
`nextSequence()`.

- [ ] **Step 3: Implement explicit opaque identities**

Change the helper to receive the immutable ID separately from the display
sequence. Keep `nextSequence()` only for the human-readable default name and
create the draft with
`createProductTypeDraft(crypto.randomUUID(), nextSequence())`. Update test
fixtures to pass deterministic IDs.

- [ ] **Step 4: Run focused tests and verify GREEN**

Run the command from Step 2. Expected: PASS.

### Task 2: Reserve unsupported occupied document IDs

**Files:**
- Modify: `products/tests/schema-admin-service.spec.ts`
- Modify: `products/server/services/product-type-admin-service.ts`

**Interfaces:**
- Produces error: `PRODUCT_TYPE_ID_CONFLICT: <id>`.
- Preserves current-shape `_rev` update behavior.

- [ ] **Step 1: Write the failing service regression test**

Insert an old-shape document at `product_type:standard`, call
`saveProductType(unsavedType())`, and expect rejection with:

```text
PRODUCT_TYPE_ID_CONFLICT: standard
```

Also assert persistence `put` is not reached by checking the stored old
document remains unchanged.

- [ ] **Step 2: Run the service test and verify RED**

```bash
bunx vitest --config vitest.config.ts products/tests/schema-admin-service.spec.ts
```

Expected: FAIL with creation succeeding in the in-memory persistence (the
runtime equivalent is CouchDB conflict).

- [ ] **Step 3: Implement occupied-ID detection**

After reading the exact document ID, throw `PRODUCT_TYPE_ID_CONFLICT` when a
non-null value exists but fails `isEmbeddedProductTypeDocument`. Keep stale
revision handling unchanged for supported documents.

- [ ] **Step 4: Run the service test and verify GREEN**

Run the command from Step 2. Expected: PASS.

### Task 3: Normalize Product Type conflicts to HTTP 409

**Files:**
- Modify: `products/tests/catalog-errors.spec.ts`
- Modify: `products/tests/server-boundaries.spec.ts`
- Modify: `products/server/utils/catalog-errors.ts`
- Modify: `products/server/api/admin/products/types/index.post.ts`
- Modify: `products/server/api/admin/products/types/[id].put.ts`
- Modify: `products/server/api/admin/products/types/[id].delete.ts`

**Interfaces:**
- `normalizeCatalogError(new Error("PRODUCT_TYPE_ID_CONFLICT: x"))` returns an
  H3 error with status code 409.
- Product Type POST/PUT/DELETE routes use
  `withCatalogErrorNormalization`.

- [ ] **Step 1: Write failing error and route-boundary assertions**

Add `PRODUCT_TYPE_ID_CONFLICT`, `PRODUCT_TYPE_CONFLICT`,
`PRODUCT_TYPE_SLUG_CONFLICT`, `PRODUCT_TYPE_IN_USE`, and
`COMMERCE_MODE_MIGRATION_REQUIRED` to the 409 mapping expectations. Assert all
three Product Type mutation routes call `withCatalogErrorNormalization`.

- [ ] **Step 2: Run tests and verify RED**

```bash
bunx vitest --config vitest.config.ts products/tests/catalog-errors.spec.ts products/tests/server-boundaries.spec.ts
```

Expected: FAIL because these routes currently expose service errors directly
and several Product Type prefixes are not normalized.

- [ ] **Step 3: Implement error normalization**

Add the Product Type conflict prefixes to the 409 set and wrap mutation service
calls with `withCatalogErrorNormalization`.

- [ ] **Step 4: Run focused tests and verify GREEN**

Run the command from Step 2. Expected: PASS.

### Task 4: Add bottom Save type actions

**Files:**
- Create: `products/app/components/builder/ProductTypeFormActions.vue`
- Modify: `products/tests/product-type-editor-component.spec.ts`
- Modify: `products/tests/product-type-admin-pages.spec.ts`
- Modify: `products/app/pages/admin/products/types/new.vue`
- Modify: `products/app/pages/admin/products/types/[id]/edit.vue`

**Interfaces:**
- `ProductTypeFormActions` props: `saving`, `deleting`, `showDelete`.
- Emits: `save`, `cancel`, `remove`.
- Both new and edit pages render the component below `ProductTypeEditor`.

- [ ] **Step 1: Write failing component/page tests**

Mount the action component and assert labels, pending states, and emitted
events. Assert new/edit page sources render the action component after the
editor, and that the new page no longer contains visible `Add type` copy.

- [ ] **Step 2: Run tests and verify RED**

```bash
bunx vitest --config vitest.config.ts products/tests/product-type-editor-component.spec.ts products/tests/product-type-admin-pages.spec.ts
```

Expected: FAIL because the component and bottom action rows do not exist.

- [ ] **Step 3: Implement shared top and bottom actions**

Create the normal-flow `.form-actions` component. Use it in the header action
slot and after `ProductTypeEditor` on both pages, wiring all copies to the
existing page-owned save/cancel/remove functions. Use **Save type** and
**Saving…** consistently.

- [ ] **Step 4: Run focused tests and verify GREEN**

Run the command from Step 2. Expected: PASS.

### Task 5: Documentation and full verification

**Files:**
- Modify: `products/docs/README.md`
- Modify: `products/docs/getting-started-new-app.md`
- Create: `products/docs/implementation_results/2026-07-30-product-type-save-actions-and-id-conflicts.md`

**Interfaces:**
- Documents bottom save actions, opaque identities, and HTTP 409 conflict
  behavior.

- [ ] **Step 1: Update current guidance and result record**

Document that top and bottom Save type actions invoke the same persistence
flow, new IDs are opaque, and occupied old IDs return a domain 409 without
adding legacy compatibility.

- [ ] **Step 2: Run active-source scans and diff checks**

```bash
git diff --check
rg -n '"Add type"|Adding…' products/app/pages/admin/products/types
```

Expected: `git diff --check` passes and the copy/sequence scan has no matches.

- [ ] **Step 3: Run full verification**

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
```

Expected: all tests and the composed Nuxt consumer production build pass.

- [ ] **Step 4: Commit the implementation**

Stage only Products files changed by this plan and commit with:

```bash
git commit -m "fix(products): make type saves reliable"
```
