# Products Customizable Select Picker Design

**Date:** 2026-07-22
**Status:** Approved

## Problem

Products forms use semantic native `<select>` and `<option>` elements. On
macOS, the opened operating-system picker ignores ordinary option typography
and renders at a substantially larger scale than the closed control. This
affects every Products dropdown, regardless of its parent field width.

Browser inspection confirms the CSS boundary: options compute to 14px, but the
native popup remains oversized. Changing grid columns, select width, or regular
`option` font declarations cannot control the operating-system surface.

## Solution

Use the platform's customizable-select mode for every select beneath
`.pa-frame`:

```css
@supports (appearance: base-select) {
  .pa-frame select,
  .pa-frame select::picker(select) {
    appearance: base-select;
  }
}
```

This retains the existing native elements, values, change events, focus
behavior, disabled state, Vue bindings, labels, and test selectors while moving
the opened picker into a CSS-controllable rendering path.

## Visual treatment

The closed control remains 44px high and uses the existing Products form-control
style. The opened picker uses:

- white surface and dark Products text;
- a one-pixel neutral border;
- 10px corner radius;
- a restrained elevation shadow;
- compact 14px option text;
- approximately 36px option rows;
- a bounded height with vertical scrolling for long renderer lists;
- accent-soft hover/current states;
- an accent selected checkmark;
- visible keyboard focus;
- legible disabled and unavailable options.

The picker must not introduce serif typography, dark operating-system menu
surfaces, oversized option rows, or horizontal overflow.

## Scope

The rule applies to every Products-owned select rendered inside
`ProductAdminFrame`, including:

- Fields renderer, value type, cardinality, scope, and status;
- Product Type commerce mode;
- product status and SKU controls;
- category parent selectors;
- form-builder width, scope, and destination-section controls;
- dynamic select renderers.

No individual select component or Vue listbox abstraction is introduced.

## Compatibility and accessibility

Customizable-select support is feature-detected with `@supports`. Supporting
browsers use the controlled picker. Unsupported browsers retain their native
select popup rather than receiving a partially functional replacement.

Because the DOM remains `<select>/<option>`, existing keyboard navigation,
screen-reader semantics, form association, Vue `change` events, disabled
behavior, and accessible names remain intact.

Motion is limited to existing short color/shadow transitions and respects the
Products reduced-motion rule.

## Verification

Automated source tests will require:

- the `@supports (appearance: base-select)` guard;
- customizable appearance on both the select and picker;
- explicit picker surface, radius, shadow, maximum height, and overflow;
- compact option sizing and selected/focus treatment;
- continued native `<select>` markup in the Fields editor.

Authenticated browser QA will open dropdowns on desktop and mobile Chromium,
capture screenshots, and verify compact visible option rows, bounded menus,
keyboard selection, unchanged values/events, 44px closed controls, and zero
horizontal overflow.

The full Products and Orders suite plus the composed consumer Nuxt build must
pass before completion.

## Non-goals

- No custom Vue combobox or listbox.
- No change to option data, ordering, labels, values, or persistence.
- No change to non-Products admin pages.
- No attempt to override unsupported operating-system native popup internals.
