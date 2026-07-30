# Product Type Overview Facts Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Product Type overview facts readable by removing conflicting nested grid rules and adding a stable mobile stack.

**Architecture:** `ProductTypeOverview` delegates fact-row geometry to the shared Products admin visual system. The component retains only content-specific typography, while shared CSS owns desktop label/value columns and the mobile one-column fallback.

**Tech Stack:** Vue 3, scoped Vue CSS, shared Products CSS, Vitest.

## Global Constraints

- Continue directly on `products-layer`.
- Do not change Product Type data or behavior.
- Keep the overview’s existing saved-type rail and summary content.
- Persist the result under `products/docs/implementation_results/`.

---

### Task 1: Stabilize overview fact rows

**Files:**
- Modify: `products/tests/products-admin-visual-system.spec.ts`
- Modify: `products/app/components/builder/ProductTypeOverview.vue`
- Modify: `products/app/assets/css/products-admin.css`

**Interfaces:**
- Shared `.summary-facts > div` owns desktop label/value columns.
- At `max-width: 800px`, fact rows use `grid-template-columns: minmax(0, 1fr)`.

- [ ] **Step 1: Write the failing visual contract test**

Read the overview and shared stylesheet sources. Assert:

```ts
expect(overview).not.toMatch(
  /\.summary-facts\s*\{[^}]*grid-template-columns:\s*repeat\(3/,
);
expect(overview).not.toContain("overflow-wrap: anywhere");
expect(css).toMatch(
  /@media \(max-width: 800px\)[\s\S]*\.summary-facts > div\s*\{[\s\S]*grid-template-columns: minmax\(0, 1fr\)/,
);
```

- [ ] **Step 2: Run the focused test and verify RED**

```bash
bunx vitest --config vitest.config.ts products/tests/products-admin-visual-system.spec.ts
```

Expected: FAIL because the component still defines three columns and
`overflow-wrap: anywhere`, and shared CSS has no mobile fact-row override.

- [ ] **Step 3: Implement the shared row layout**

Remove the component’s `.summary-facts` three-column rule and child grid rule.
Change value wrapping to `overflow-wrap: break-word`. Add a shared mobile rule:

```css
.pa-frame .pa-frame__content .summary-facts > div {
  grid-template-columns: minmax(0, 1fr);
  gap: 0.25rem;
}
```

- [ ] **Step 4: Run the focused test and verify GREEN**

Run the command from Step 2. Expected: PASS.

### Task 2: Documentation and verification

**Files:**
- Create: `products/docs/implementation_results/2026-07-30-product-type-overview-facts-layout.md`

**Interfaces:**
- Records the CSS root cause, fixed layout, and verification evidence.

- [ ] **Step 1: Write the implementation result**

Document the conflicting component/shared grids, final full-width rows, mobile
stack, and test/build evidence.

- [ ] **Step 2: Run full verification**

```bash
git diff --check
bunx vitest --config vitest.config.ts products/tests orders/tests
```

Expected: all tests and the composed consumer production build pass.

- [ ] **Step 3: Commit**

Stage only the Products files from this plan and commit:

```bash
git commit -m "fix(products): stabilize type overview facts"
```

