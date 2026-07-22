# Products Admin Modern Visual System Design

**Date:** 2026-07-22
**Status:** Approved

## Goal

Restyle every `/admin/products/**` page to use a simple, modern application UI
inspired by the supplied Settings reference: white cards on a soft gray page,
sans-serif typography, rounded controls, subtle borders and shadows, restrained
orange accents, and substantially fewer decorative elements.

The redesign changes presentation only. Existing routes, capabilities, stores,
API contracts, form state, validation, selection, saving, deletion, migration,
and responsive behavior remain functionally unchanged.

## Scope

The visual system covers:

- `/admin/products`
- `/admin/products/new`
- `/admin/products/:id`
- `/admin/products/categories`
- `/admin/products/migrations`
- `/admin/products/types`
- `/admin/products/fragments`
- `/admin/products/fields`

It also covers every Products-owned component rendered by those pages:

- `ProductAdminFrame`
- catalog lists and empty states
- product, SKU, inventory, category, and dynamic-field editors
- Product Types, Form Fragments, and Fields workbenches
- form builder categories, sections, placements, fragment controls, and empty
  states
- page actions, validation messages, status indicators, and destructive actions

## Design Principles

### Modern application UI

Use the consuming `admin_workspace` sans-serif font stack. Products must not
introduce Georgia or another serif face. Page titles should be prominent but
compact, using normal application-heading proportions rather than editorial
display scale.

Use sentence/title case for visible labels. Remove decorative uppercase copy,
excessive tracking, rotated badges, numbered section rails, oversized serif
headings, paper metaphors, and repeated eyebrow labels where they do not convey
state.

### Restrained surfaces

Use a soft gray application background and white content cards. Cards use a
light neutral border, modest radius, and low-elevation shadow. Nested surfaces
should not become a stack of outlined boxes: use spacing and headings first,
then one subtle nested background only when hierarchy needs reinforcement.

Remove thick black bars, most horizontal rules, dashed separators, and beige
panels. Keep a one-pixel divider only for dense repeated rows, table headings,
or a destructive/action boundary where spacing alone is insufficient.

### Controlled accent color

Retain orange as the Products accent, but use it only for primary actions,
selected navigation/list rows, focus indicators, meaningful status accents,
warnings, and destructive emphasis. Large orange surfaces are reserved for the
primary action. Secondary actions use white or transparent surfaces with a
neutral border.

## Shared Tokens

`ProductAdminFrame` establishes the following CSS custom properties beneath
`.pa-frame`, and every Products component consumes them:

```css
--pa-page: #f6f7f9;
--pa-surface: #ffffff;
--pa-surface-muted: #f9fafb;
--pa-text: #172033;
--pa-text-muted: #667085;
--pa-accent: #e35b16;
--pa-accent-hover: #c9480d;
--pa-accent-soft: #fff4e8;
--pa-border: #e1e5ea;
--pa-border-strong: #cfd5dc;
--pa-danger: #b42318;
--pa-danger-soft: #fff1f0;
--pa-radius-sm: 0.5rem;
--pa-radius: 0.75rem;
--pa-radius-lg: 1rem;
--pa-shadow-sm: 0 1px 3px rgb(16 24 40 / 0.08);
--pa-shadow: 0 4px 14px rgb(16 24 40 / 0.08);
--pa-focus: 0 0 0 3px rgb(227 91 22 / 0.2);
```

Controls use a minimum height of `2.75rem`, a white background, a one-pixel
border, `0.625rem` radius, and a visible accent focus ring. Primary buttons use
the accent surface; secondary buttons use a white surface; destructive buttons
use danger text/surface. Disabled controls remain legible and visibly inactive.

## Styling Architecture

Create a Products-owned shared admin stylesheet loaded by the Products Nuxt
layer. Scope shared rules beneath `.pa-frame` so they cannot affect unrelated
admin pages in consuming applications. The stylesheet owns tokens and shared
primitives for:

- page headers and descriptions
- action groups and button variants
- cards and muted panels
- labels, inputs, selects, and textareas
- selectable list rows and selected states
- empty, loading, validation, warning, and destructive states
- compact metrics and status badges

Existing scoped component styles remain responsible for component-specific
layout, but they must consume the shared tokens and remove conflicting legacy
typography, paper colors, thick/dashed rules, and decorative treatments.

## Page Patterns

### Page frame

The frame uses a compact header with title and description on the left and
rounded actions on the right. The header may use a single subtle bottom border
to separate it from page content. Eyebrow copy should be hidden or restyled as a
small contextual label only when it adds information.

### Two-column workbenches

Types, Fragments, Fields, and Categories keep their existing two-column
information architecture. The left list becomes a white navigation card with
clean selectable rows. The selected row uses the accent-soft background,
accent text or border, and `aria-current`; it must not rely on color alone.

The right overview/editor becomes one or more white cards. Identity fields,
summary facts, metrics, references, builders, and actions use spacing and card
grouping rather than heavy lines. Existing explicit Edit, New, Save/Add, Cancel,
and Delete rules remain unchanged.

### Product catalog and editors

The catalog retains its current responsive list/table semantics but becomes a
white card with a restrained header and one-pixel row dividers. Product names
use sans-serif semibold text.

Product, SKU, inventory, category, and migration editors retain their current
field grouping. Remove numbered rails, rotated stamps, striped backgrounds,
serif section titles, and decorative top bars. Section headings become compact
sans-serif headings; fields use consistent bordered controls; related groups
sit inside white cards with modest spacing.

### Form builder

Categories, sections, field placements, fragment controls, and empty states use
the same card and control primitives. Nested hierarchy is communicated with
spacing, muted backgrounds, and indentation rather than repeated hard borders
or dashed rules. Drag/move affordances, visibility flags, select controls, and
destructive actions remain functionally unchanged.

## Responsive Behavior

Above `800px`, preserve existing two-column workbenches and form grids. Below
`800px`, list and detail/editor panels stack into one column. Multi-column form
grids collapse progressively without horizontal scrolling.

At mobile widths:

- page actions wrap and may become full-width when two actions would crowd;
- cards reduce padding while preserving hierarchy;
- controls and clickable rows retain at least a `44px` touch target;
- SKU and placement rows use responsive stacking rather than compressed fixed
  columns;
- Required/Public and similar boolean controls keep the checkbox and copy
  adjacent;
- save/cancel/destructive actions remain reachable by normal scrolling;
- no component may increase document width beyond the viewport.

## Accessibility

- Preserve semantic headings, labels, native controls, button types, and
  `aria-current` behavior.
- Keep visible `:focus-visible` or `:focus-within` treatment on every interactive
  element.
- Meet accessible contrast for text, muted copy, borders, selected states, and
  disabled controls.
- Status, warning, selected, and destructive states must include text or shape,
  not color alone.
- Keep validation errors adjacent to their fields and preserve `role="alert"`
  where already used.

## Non-Goals

- No route, store, API, database, capability, or schema changes.
- No draft, publish, or version-management behavior.
- No information-architecture rewrite or new navigation model.
- No changes to non-Products admin pages.
- No new font dependency or external design-system package.
- No persistent QA data unless it can be safely restored or deleted.

## Verification

Implementation proceeds in four reviewable batches:

1. Shared tokens, frame, controls, cards, buttons, and page headers.
2. Product Types, Form Fragments, Fields, and form-builder workbenches.
3. Catalog, product/SKU/inventory editors, Categories, and Migrations.
4. Responsive/accessibility cleanup, documentation, and full regression.

Tests will assert that Products admin source no longer contains serif font
declarations, legacy paper token colors, thick decorative bars, rotated badges,
or repeating striped backgrounds. Component tests will pin shared classes,
selected states, action variants, native controls, and mobile-sensitive markup
without replacing behavioral coverage.

Authenticated browser verification will visit every Products admin route at a
desktop width and a mobile width. It will capture screenshots and verify page
headers, list selection, overview/editor states, form controls, empty states,
actions, focus, touch targets, and horizontal overflow. Existing Products and
Orders suites plus the composed consumer production build must pass before the
redesign is complete.
