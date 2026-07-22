# Products Admin Modern Visual System

**Date:** 2026-07-22
**Branch:** `products-layer`

## Result

Every Products-owned admin route now uses a simple application UI aligned with
the supplied Settings reference: a soft gray page, white rounded cards, subtle
borders and shadows, compact sans-serif headings, consistent bordered controls,
44px actions, and restrained orange accents.

The redesign is presentation-only. Routes, stores, APIs, CouchDB documents,
product/SKU modes, editor state machines, validation, explicit edit rules,
overwrite behavior, and save/delete semantics are unchanged.

## Shared visual system

The layer now registers
`app/assets/css/products-admin.css` directly from `ProductAdminFrame`. All
shared rules are scoped beneath `.pa-frame`, preventing Products styles from
leaking into unrelated admin pages. Component ownership also lets an already
running consumer dev server discover and hot-reload the stylesheet without
requiring Nuxt to reprocess the layer's configuration.

The shared system provides:

- page, surface, text, accent, border, danger, radius, shadow, and focus tokens;
- compact page headers and wrapping action groups;
- primary, secondary, and destructive buttons;
- cards, muted panels, selectable lists, empty states, alerts, statuses, and
  metrics;
- consistent native inputs, selects, textareas, checkboxes, labels, help text,
  and focus indicators;
- responsive one-column workbenches, full-width mobile actions, 44px touch
  targets, and overflow protection.

## Route and component changes

- Catalog: white card, compact table header, subtle row separators, modern
  product typography, and a simplified empty state.
- New/Edit product: compact product heading, clean identity/schema/SKU cards,
  hidden decorative number rails, simplified state badge, modern field groups,
  and responsive rail/editor grids.
- Product Types, Form Fragments, and Fields: white saved-item navigation cards,
  accent-soft selected rows, clean read-only summaries, explicit editor cards,
  and modern Add/Save/Cancel/Delete actions.
- Form builder: categories, sections, placements, reusable fragments, and empty
  states now express hierarchy through spacing and muted surfaces rather than
  heavy bars and paper styling.
- Categories: modern list/form workbench with stacked mobile layout.
- Migrations: plain card and proof panels replace the striped legacy surface.
- SKU, inventory, category-picker, and dynamic-field controls use the same
  card, control, error, and mobile patterns.

Removed throughout the Products UI:

- Georgia and generic serif declarations;
- beige paper colors `#eee6da`, `#fff8ed`, and `#f3ece1`;
- thick top/bottom separators;
- rotated status stamps;
- repeating striped backgrounds.

## Behavior preserved

- Saved types, fragments, and fields remain overview-first and require an
  explicit Edit action.
- New editor drafts remain local and unsaved until their form-local Add button
  is used.
- Product Types still support simple/one-SKU and variant/product-with-SKUs
  commerce modes.
- Renderer selection remains a native dropdown populated from the renderer
  registry.
- Required/Public controls remain native checkboxes with adjacent label and
  help copy.
- Save/Add and Cancel actions remain reachable through normal document
  scrolling; no sticky behavior was introduced.
- No draft, publish, version, or schema-management lifecycle was reintroduced.

## Automated verification

Final command:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
```

Result: **42 test files passed, 206 tests passed**. The suite includes the real
composed Nuxt consumer production build.

Additional verification:

```bash
git diff --check
rg -n "Georgia|font-family:[^;]*(serif)|rotate\(|repeating-linear-gradient|#eee6da|#fff8ed|#f3ece1|border(?:-top|-bottom)?:\s*2px" products/app --glob '*.vue' --glob '*.css'
```

Result: no whitespace errors and no prohibited legacy visual treatments.

## Authenticated browser QA

Consumer: `apps/with-ui-2`, which composes `orders -> products` and
`admin_workspace`. A separate temporary dev instance was started on port 6020
to force Nuxt to reload the new layer stylesheet registration, authenticated,
tested, and stopped afterward. No consumer source was edited.

Verified at `1440 x 1000` and `390 x 844`:

- `/admin/products`
- `/admin/products/new`
- `/admin/products/categories`
- `/admin/products/migrations`
- `/admin/products/types`
- `/admin/products/fragments`
- `/admin/products/fields`

For every route:

- Products headings resolved to the consuming workspace's `Inter Tight`
  sans-serif stack;
- every detected Products card had a white background;
- page actions measured 44px high;
- no visible interactive control was below the 44px target in overview states;
- document horizontal overflow was zero at desktop and mobile widths.

Local-only New Type, New Fragment, and New Field drafts were opened without
saving. Type and Fragment Add actions measured 44px. The Field renderer was a
native `SELECT` with nine registered options; Required/Public retained adjacent
grid layouts. A mobile flex-basis regression found during QA was fixed and
pinned by a test: the Field Add button now measures 44px high, spans the mobile
form width, scrolls fully into view, and produces zero horizontal overflow.

The catalog contained no products, so an existing `/admin/products/:id` route
could not be inspected without creating persistent QA data. No product, type,
fragment, field, category, inventory, or migration document was written.

Representative screenshots were captured outside the repository:

- `~/.dev-browser/tmp/products-type-editor-desktop.png`
- `~/.dev-browser/tmp/products-field-editor-mobile-fixed.png`
- `~/.dev-browser/tmp/products-fragments-header-fixed.png`

### Header hierarchy follow-up

The initial stylesheet registration lived only in `products/nuxt.config.ts`.
An already running consumer could hot-reload the new Vue markup without
re-evaluating that layer configuration, producing unstyled context, title,
description, and action labels. The dependency now lives on
`ProductAdminFrame` as an external SFC style, while the stylesheet remains
scoped under `.pa-frame`.

This exact case was verified against the original consumer process without
restarting it. The Form Fragments header resolved to a 12px orange context
label, a 37.6px dark title at weight 750, a 15.2px muted description, and a
44px action. Cards resolved to a 16px radius and the page had zero horizontal
overflow.

### Compact field dropdown follow-up

The Renderer label previously received the same full-row grid treatment as
long text areas. Its native select therefore measured 698px on desktop—twice
the 341px width of Value type, Cardinality, Scope, and Status—and the operating
system popup inherited that oversized width. Renderer now uses the standard
form column, while only actual wide text fields span both columns. Native menu
options also receive an explicit 14px font size.

Authenticated browser measurements after the change:

- desktop: Renderer, Value type, and Cardinality are all `341 x 44px`;
- mobile: the same controls are all `292 x 44px` and fill the single-column
  form naturally;
- option text resolves to 14px in both layouts.

Screenshot: `~/.dev-browser/tmp/products-fields-dropdowns-compact.png`.

### Customizable select picker follow-up

The remaining oversized-menu problem was inside the operating-system popup,
not the parent field. Although normal `option` styles computed to 14px, macOS
continued to render the opened native menu with its own large typography. The
Products frame now feature-detects CSS customizable selects and applies
`appearance: base-select` to both the closed select and `::picker(select)`.
Unsupported browsers keep their native picker unchanged.

Authenticated QA Chromium reported support for `base-select`,
`::picker(select)`, `option::checkmark`, and `select::picker-icon`. The opened
picker resolved to a white surface with a 10px radius, bounded 320px height,
vertical scrolling, and the shared Products shadow. Option text measured 14px
with 36px minimum rows; the closed controls remained 44px high.

At `1440 x 1000`, the Renderer picker displayed all nine registered options in
the compact in-page surface. At `390 x 844`, the Renderer remained 292px wide,
the picker stayed inside the viewport, and document horizontal overflow was
zero. Keyboard verification used Space, End, Home, Enter, and Escape: the
Cardinality value changed from `one` to `many` and back, Escape closed without
changing the value, and native `change` events fired. Renderer, Value type,
Cardinality, Scope, and Status were each changed and restored successfully.

Screenshots:

- `~/.dev-browser/tmp/products-select-picker-desktop.png`
- `~/.dev-browser/tmp/products-select-picker-mobile.png`

The local New Field draft was cancelled after QA. No field document was saved.

## Known limitations

- Product edit visual QA requires a consumer with an existing product. The
  editor is covered by component tests and the composed consumer build in this
  run, but no persistent fixture was created solely for browser inspection.
