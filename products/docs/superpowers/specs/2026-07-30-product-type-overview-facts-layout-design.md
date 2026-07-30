# Product Type Overview Facts Layout Design

## Goal

Fix the Product Type overview’s right column so Name, Slug, and Commerce mode
remain readable at desktop and mobile widths.

## Root cause

`ProductTypeOverview.vue` gives `.summary-facts` three equal columns and gives
each fact its own one-column grid. The shared Products admin stylesheet also
styles `.summary-facts > div` as a two-column label/value row.

The shared selector wins for the child layout. Each fact therefore becomes a
two-column row inside one narrow third of the summary card. Combined with
`overflow-wrap: anywhere`, the value column collapses and renders one or two
characters per line.

## Layout

The overview will use the shared summary-facts pattern without component-level
column overrides:

- the facts container is one vertical list;
- every fact is a full-width label/value row;
- labels use the shared compact label column;
- values consume the remaining width;
- values use normal wrapping and may break only genuinely unbroken long text.

At widths up to 800px, each fact stacks its label above its value. The outer
saved-types/summary layout already becomes one column at that breakpoint.

## Scope

The change is limited to `ProductTypeOverview.vue` and the shared responsive
fact-row rule. It does not change Product Type data, selection, editing, or
persistence.

## Testing

- A visual-system source test prevents the overview from restoring the
  conflicting three-column fact layout or `overflow-wrap: anywhere`.
- The test requires the shared mobile fact rows to become one column.
- Existing component behavior tests continue covering the displayed values.
- The complete Products and Orders suites and composed consumer build run
  before completion.

