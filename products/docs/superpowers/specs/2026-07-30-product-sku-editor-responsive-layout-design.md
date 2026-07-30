# Product SKU Editor Responsive Layout Design

## Goal

Keep simple and variant SKU controls readable when the product editor’s main
column is narrower than the viewport.

## Root cause

The simple SKU row uses five fractional columns:

```css
1.4fr 1fr 0.7fr 0.55fr 0.8fr
```

The product editor simultaneously reserves an 18rem right rail. At desktop
viewports where the outer editor still uses two columns, the Currency and
Status tracks can shrink below the usable width of their labels and controls.
The existing 900px viewport media query does not reflect the main column’s
actual available width.

The variant SKU row uses the same pattern with additional fixed index and
remove tracks, so it has the same structural risk.

## Simple SKU layout

The simple SKU grid will use:

```css
grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
```

Fields stay on one row when five usable tracks fit. Otherwise they wrap onto
additional rows without collapsing below 9rem. At narrow mobile widths the
existing responsive rule keeps a single column.

## Variant SKU layout

Each variant becomes a responsive card-like row:

- the index spans the full row header;
- Name, Code, Price, Currency, and Status live in an auto-fit grid with the
  same usable minimum width;
- Remove remains an explicit action in the row header;
- dynamic SKU fields and inventory continue spanning the full row.

This requires grouping the five stable controls inside a dedicated
`.pe-sku-controls` element rather than forcing all children into one fixed grid.

## Wrapping

SKU labels and native select values use normal wrapping. The layout must not
depend on character-level breaking to fit controls.

## Scope

This is a presentation-only change. SKU values, updates, status options,
inventory behavior, dynamic fields, and persistence remain unchanged.

## Testing

- Visual source tests require auto-fit minimum-width grids for simple and
  variant stable controls.
- Component tests continue verifying simple and variant status controls.
- Variant component tests verify the stable controls remain grouped without
  changing emitted updates.
- Full Products and Orders suites and the composed consumer build run before
  completion.

