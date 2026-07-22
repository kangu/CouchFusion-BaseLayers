# Products Customizable Select Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace oversized macOS-native Products dropdown popups with compact, CSS-controlled customizable select pickers while retaining native select semantics and Vue events.

**Architecture:** Extend the existing `.pa-frame`-scoped Products admin stylesheet with a feature-detected `appearance: base-select` block. Both the closed `<select>` and `::picker(select)` opt into customizable rendering; Vue templates, option data, bindings, and event handlers remain unchanged.

**Tech Stack:** Nuxt 4 layer, Vue 3 SFCs, CSS customizable selects, Vitest, Chromium browser QA.

## Global Constraints

- Preserve native `<select>` and `<option>` markup, values, order, labels, disabled states, accessible names, keyboard behavior, and Vue `change` events.
- Scope every rule beneath `.pa-frame`; do not affect non-Products pages.
- Use `@supports (appearance: base-select)` so unsupported browsers retain their native picker.
- Closed controls remain at least 44px high.
- Picker option text is 14px and rows are approximately 36px high.
- The picker is white, bounded, vertically scrollable, rounded, and shadowed.
- Add no Vue component, JavaScript state, dependency, or custom ARIA listbox.

---

### Task 1: Add compact customizable select rendering and verify it

**Files:**

- Modify: `products/tests/products-admin-visual-system.spec.ts`
- Modify: `products/app/assets/css/products-admin.css`
- Modify: `products/docs/implementation_results/2026-07-22-products-admin-modern-visual-system.md`

**Interfaces:**

- Consumes: native `<select>` elements beneath `ProductAdminFrame` and existing Products CSS tokens.
- Produces: a feature-detected CSS picker surface; no Vue or TypeScript API.

- [ ] **Step 1: Write the failing visual regression test**

Add to `products/tests/products-admin-visual-system.spec.ts`:

```ts
it("styles the opened Products select picker instead of the OS popup", () => {
  const css = source("products/app/assets/css/products-admin.css");

  expect(css).toContain("@supports (appearance: base-select)");
  expect(css).toMatch(
    /\.pa-frame select,\s*\.pa-frame select::picker\(select\) \{\s*appearance: base-select;/,
  );
  expect(css).toContain(".pa-frame select::picker(select)");
  expect(css).toContain("max-height: min(20rem, 60vh);");
  expect(css).toContain("overflow-y: auto;");
  expect(css).toContain("box-shadow: var(--pa-shadow);");
  expect(css).toContain("min-height: 2.25rem;");
  expect(css).toContain(".pa-frame select option:checked");
  expect(css).toContain(".pa-frame select option::checkmark");
  expect(css).toContain(".pa-frame select::picker-icon");
});
```

Keep the existing assertion that the Fields renderer remains a native select.

- [ ] **Step 2: Run the red phase**

Run:

```bash
bunx vitest --config vitest.config.ts products/tests/products-admin-visual-system.spec.ts
```

Expected: FAIL because customizable picker, bounded overflow, checkmark, and
picker-icon styles are absent.

- [ ] **Step 3: Implement the minimal customizable picker CSS**

Add after the existing select typography rule in
`products/app/assets/css/products-admin.css`:

```css
@supports (appearance: base-select) {
  .pa-frame select,
  .pa-frame select::picker(select) {
    appearance: base-select;
  }

  .pa-frame select {
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .pa-frame select::picker(select) {
    max-height: min(20rem, 60vh);
    margin-top: 0.35rem;
    overflow-x: hidden;
    overflow-y: auto;
    border: 1px solid var(--pa-border-strong);
    border-radius: 0.625rem;
    background: var(--pa-surface);
    color: var(--pa-text);
    box-shadow: var(--pa-shadow);
  }

  .pa-frame select option {
    display: flex;
    min-height: 2.25rem;
    align-items: center;
    gap: 0.55rem;
    padding: 0.5rem 0.7rem;
    border: 0;
    background: var(--pa-surface);
    color: var(--pa-text);
    font-size: 0.875rem;
    line-height: 1.25;
    cursor: pointer;
  }

  .pa-frame select option:hover,
  .pa-frame select option:focus-visible,
  .pa-frame select option:checked {
    background: var(--pa-accent-soft);
    color: var(--pa-accent-hover);
  }

  .pa-frame select option:checked {
    font-weight: 700;
  }

  .pa-frame select option:disabled {
    color: var(--pa-text-muted);
    cursor: not-allowed;
    opacity: 0.55;
  }

  .pa-frame select option::checkmark {
    color: var(--pa-accent);
  }

  .pa-frame select::picker-icon {
    color: var(--pa-text-muted);
    transition: rotate 150ms ease;
  }

  .pa-frame select:open::picker-icon {
    rotate: 180deg;
  }
}
```

Keep the unguarded select/option font rule as the fallback.

- [ ] **Step 4: Run focused automated verification**

Run:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/products-admin-visual-system.spec.ts \
  products/tests/product-field-editor-component.spec.ts \
  products/tests/product-renderer-options.spec.ts \
  products/tests/product-editor.spec.ts \
  products/tests/form-builder.spec.ts
```

Expected: every test passes without removing native select assertions.

- [ ] **Step 5: Verify the opened picker in the authenticated consumer**

Use the existing `with-ui-2` consumer session. First verify:

```js
({
  baseSelect: CSS.supports("appearance", "base-select"),
  picker: CSS.supports("selector(::picker(select))"),
  checkmark: CSS.supports("selector(option::checkmark)"),
  icon: CSS.supports("selector(select::picker-icon)"),
})
```

Expected in QA Chromium: every value is `true`.

At `1440 x 1000`, open a local New Field draft and each dropdown. Verify:

- a white in-page picker replaces the dark macOS menu;
- option text is 14px and rows are approximately 36px;
- Renderer is capped at `min(20rem, 60vh)` and scrolls;
- hover/focus and selected options use accent-soft treatment;
- the selected option shows the accent checkmark;
- Arrow keys, Home/End, Enter, and Escape retain native behavior;
- Renderer, Value type, Cardinality, Scope, and Status still update.

At `390 x 844`, repeat Renderer and Cardinality. Verify the picker stays in the
viewport and document horizontal overflow is zero.

Capture:

- `~/.dev-browser/tmp/products-select-picker-desktop.png`
- `~/.dev-browser/tmp/products-select-picker-mobile.png`

Do not save the local Field draft.

- [ ] **Step 6: Record the follow-up result**

Append “Customizable select picker follow-up” to
`products/docs/implementation_results/2026-07-22-products-admin-modern-visual-system.md`
with the native-popup root cause, feature detection/fallback, browser
measurements, screenshots, keyboard/value-event evidence, and confirmation that
no document was saved.

- [ ] **Step 7: Run complete verification**

Run:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
git diff --check
```

Expected: full Products and Orders suite passes, including the consumer Nuxt
build, and the diff has no whitespace errors.

- [ ] **Step 8: Commit**

```bash
git add \
  products/app/assets/css/products-admin.css \
  products/tests/products-admin-visual-system.spec.ts \
  products/docs/implementation_results/2026-07-22-products-admin-modern-visual-system.md
git diff --cached --check
git commit -m "fix(products): customize select picker rendering"
```

## Completion criteria

- Supporting browsers use the compact CSS-controlled picker for every Products dropdown.
- Unsupported browsers retain a functional native select.
- Native semantics, bindings, values, events, labels, and keyboard behavior remain unchanged.
- Desktop/mobile QA captures the opened picker itself.
- Full Products/Orders suite and consumer build pass.
