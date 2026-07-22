# Fields Sticky Actions Implementation Plan

> **Outcome:** Closed without implementation after authenticated browser
> verification proved that the existing Save/Add and Cancel actions are fully
> reachable through normal document scrolling. The user accepted the existing
> scroll behavior on 2026-07-22.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the Fields editor's form-local Add/Save and Cancel controls visible while a long field form is being edited.

**Architecture:** Preserve the existing `ProductFieldEditor` event and state contract. Add a stable action-bar test hook and make the existing single action group a bottom-anchored sticky surface; no duplicate actions and no page-level persistence controls are introduced.

**Tech Stack:** Nuxt 3/4 layer, Vue 3 SFC, scoped CSS, Vitest, Vue Test Utils.

## Global Constraints

- Work only on the `products-layer` branch in the layers repository.
- Keep Save/Add and Cancel inside `ProductFieldEditor`.
- Preserve current save, cancel, disabled, renderer-availability, and mobile behavior.
- Do not add draft, publish, version, or deletion behavior.
- Update `products/docs/implementation_results/` after verification.

---

### Task 1: Keep Field Form Actions Visible

**Files:**
- Modify: `products/app/components/builder/ProductFieldEditor.vue`
- Modify: `products/tests/product-field-editor-component.spec.ts`
- Create: `products/docs/implementation_results/2026-07-22-fields-sticky-actions.md`

**Interfaces:**
- Consumes: existing `save` and `cancel` component events, `saving`, `rendererAvailable`, and `modelValue._rev`.
- Produces: existing behavior plus `<div data-testid="field-form-actions">` with sticky bottom positioning.

- [ ] **Step 1: Write the failing component regression test**

Add Node file reading support and assert both DOM ownership and sticky styles:

```ts
import { readFileSync } from "node:fs";

it("keeps the form-local actions visible in a sticky editor bar", () => {
  const wrapper = mountEditor({ modelValue: createProductFieldDraft(1) });
  const actions = wrapper.get('[data-testid="field-form-actions"]');

  expect(actions.get('[data-testid="save-field"]').text()).toBe("Add field");
  expect(actions.get('[data-testid="cancel-editing"]').exists()).toBe(true);

  const source = readFileSync(
    new URL("../app/components/builder/ProductFieldEditor.vue", import.meta.url),
    "utf8",
  );
  expect(source).toMatch(/\.form-actions\s*\{[^}]*position:\s*sticky/s);
  expect(source).toMatch(/\.form-actions\s*\{[^}]*bottom:\s*0/s);
  expect(source).toMatch(/\.form-actions\s*\{[^}]*background:\s*var\(--paper-light\)/s);
});
```

- [ ] **Step 2: Run the focused test and verify RED**

Run:

```bash
bunx vitest --config vitest.config.ts products/tests/product-field-editor-component.spec.ts
```

Expected: FAIL because `field-form-actions` does not exist and `.form-actions` is not sticky.

- [ ] **Step 3: Implement the sticky form-local action bar**

Add the stable hook without changing event handlers:

```vue
<div class="form-actions" data-testid="field-form-actions">
```

Replace the existing action styling with:

```css
.form-actions {
  position: sticky;
  z-index: 3;
  bottom: 0;
  border-top: 2px solid var(--ink);
  background: var(--paper-light);
  padding: 1rem 0 max(1rem, env(safe-area-inset-bottom));
}
```

Keep the existing mobile rule that changes `.form-actions` to a vertical flex
layout, and add full-width mobile buttons:

```css
@media (max-width: 600px) {
  .form-actions button {
    width: 100%;
  }
}
```

- [ ] **Step 4: Run focused verification and confirm GREEN**

Run:

```bash
bunx vitest --config vitest.config.ts products/tests/product-field-editor-component.spec.ts
```

Expected: the component suite passes with no Vue warnings.

- [ ] **Step 5: Verify the rendered page**

Open the authenticated `/admin/products/fields` page in the local consumer.
Create a local unsaved field and verify at desktop and 390px widths that:

- Add/Save and Cancel remain visible while scrolling the form;
- the bar has an opaque background and does not cover the final checkbox rows;
- mobile buttons are stacked and full-width;
- Save/Add and Cancel retain their existing state transitions;
- no horizontal overflow or product-page JavaScript errors occur.

Do not persist QA data; cancel the local field after verification.

- [ ] **Step 6: Persist the result and run the full gate**

Create `products/docs/implementation_results/2026-07-22-fields-sticky-actions.md`
with root cause, implementation, focused test count, browser evidence, and QA
cleanup. Then run:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
git diff --check
```

Expected: all suites and the composed consumer build pass; the diff check emits
no output.

- [ ] **Step 7: Commit the verified fix**

```bash
git add \
  products/app/components/builder/ProductFieldEditor.vue \
  products/tests/product-field-editor-component.spec.ts \
  products/docs/implementation_results/2026-07-22-fields-sticky-actions.md
git commit -m "fix(products): keep field save actions visible"
```
