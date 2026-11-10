# Sidebar groups and forced folding

Date: 2026-11-10. Asked for by the products layer (a "Shop" group with Products and Orders).

## What changed

- `SidebarNavigationSection` has two optional fields:
  - `group: string` — sections with the same group are listed together under the group name,
    at the place the group first appears. In the ledger theme, sections without a group still
    share the untitled main list, which always comes first.
  - `fold: true` — the ledger theme shows the section as one sidebar link (the section title,
    the first item's icon and route) with its pages as tabs in the header, however many items
    it has. Without it, sections still fold from 4 items (`FOLD_SECTION_MIN_ITEMS`). Tabs only
    appear when a folded section has 2 or more items.
- Folded links are highlighted by the closest match: on `/admin/products/orders/1` only
  "Orders" (`/admin/products/orders`) lights up, not "Products" (`/admin/products`).
- Classic theme: grouped sections are merged into one titled block per group; other sections
  are unchanged.

Files: `app/composables/useSidebarNavigation.ts` (types), `app/layouts/admin-workspace.vue`
(`isFoldedSection`, `sidebarSections`, `sectionTabs`), `app/components/SidebarNavigation.vue`
(`isFoldedActive`).

## Example (products layer)

```ts
sections: [
  { id: 'products', title: 'Products', group: 'Shop', fold: true, items: [/* All products, Add new product, Categories */] },
  { id: 'products-orders', title: 'Orders', group: 'Shop', fold: true, items: [/* All orders, Add order */] }
]
```

Sidebar: Dashboard, Data Sync, Pages, Sign-ups, Analytics, then **SHOP**: Products, Orders.

## Checked

In apps/paleologu-prosti (ledger theme): the group heading and both links, highlight on
products pages vs. order pages, header tabs for both sections, collapsed sidebar (heading
hidden, icons kept). Apps without `group` / `fold` render as before.

## Action tabs and full-width products pages (later the same day)

- `SidebarNavigationItem.tab = "action"`: in the ledger tab bar the item is a coloured button
  (accent, plus icon or its own icon) at the right end of the bar instead of a text tab; on its
  own page it turns soft (accent-soft) so it still reads as the current page. Used by the
  products layer for "Add new product" and "Add order".
- `ledger.css` gives products-layer pages (`.pa`) the full content width, so tables and filters
  line up with the header title and the tabs (left 1.75rem in, right edge with the action
  button), and hides `.pa-head--shell` (list pages whose title the header already shows).
- Checked at 1440 and 390 in apps/paleologu-prosti: title, first tab, filters and table share the
  left edge; table and action button the right edge; no overflow at 390.
