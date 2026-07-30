# Product SKU Editor Responsive Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prevent simple and variant SKU controls from collapsing into character-width columns.

**Architecture:** Stable SKU controls use auto-fitting grids with a 9rem usable minimum instead of fixed fractions. Variant rows gain a small header plus a dedicated controls grid, while dynamic fields and inventory remain full-width descendants.

**Tech Stack:** Vue 3, scoped CSS Grid, Vitest, Vue Test Utils.

## Global Constraints

- Continue directly on `products-layer`.
- Do not change SKU values, events, validation, or persistence.
- Preserve the Product editor rail and existing mobile behavior.
- Persist the result under `products/docs/implementation_results/`.

---

### Task 1: Add responsive SKU layout contracts

**Files:**
- Modify: `products/tests/products-admin-visual-system.spec.ts`
- Modify: `products/tests/product-editor.spec.ts`

**Interfaces:**
- `.pe-sku-grid` and `.pe-sku-controls` use
  `repeat(auto-fit, minmax(min(100%, 9rem), 1fr))`.
- Variant rows contain one `.pe-sku-controls` wrapper per SKU.

- [ ] **Step 1: Write failing visual and component assertions**

Assert both component sources contain the auto-fit minimum-width expression.
Mount the variant editor through `ProductEditor` and assert one
`.pe-sku-controls` wrapper contains Name, Code, Price, Currency, and Status
controls.

- [ ] **Step 2: Run focused tests and verify RED**

```bash
bunx vitest --config vitest.config.ts products/tests/products-admin-visual-system.spec.ts products/tests/product-editor.spec.ts
```

Expected: FAIL because both editors still use fixed fractional tracks and the
variant controls have no wrapper.

### Task 2: Implement responsive simple and variant grids

**Files:**
- Modify: `products/app/components/editor/ProductEditor.vue`
- Modify: `products/app/components/editor/ProductSkuEditor.vue`

**Interfaces:**
- Simple stable controls wrap through `.pe-sku-grid`.
- Variant header owns index and remove; `.pe-sku-controls` owns stable inputs.
- `.pe-sku-dynamic` and `.pe-sku-stock` remain full width.

- [ ] **Step 1: Replace the simple fixed grid**

Set `.pe-sku-grid` to the approved auto-fit expression and retain the mobile
single-column rule.

- [ ] **Step 2: Group and restyle variant stable controls**

Add `.pe-sku-row__header` around index/remove and `.pe-sku-controls` around the
five labels. Change the row to a one-column grid and style controls with the
approved auto-fit expression.

- [ ] **Step 3: Run focused tests and verify GREEN**

Run the command from Task 1 Step 2. Expected: PASS.

### Task 3: Documentation and full verification

**Files:**
- Create: `products/docs/implementation_results/2026-07-30-product-sku-editor-responsive-layout.md`

**Interfaces:**
- Records simple/variant layout changes and verification evidence.

- [ ] **Step 1: Record the result**

Document the fixed-track root cause, auto-fit layout, variant grouping, mobile
behavior, and verification.

- [ ] **Step 2: Run final verification**

```bash
git diff --check
bunx vitest --config vitest.config.ts products/tests orders/tests
```

Expected: all tests and the composed consumer production build pass.

- [ ] **Step 3: Commit**

```bash
git commit -m "fix(products): make SKU editors responsive"
```

