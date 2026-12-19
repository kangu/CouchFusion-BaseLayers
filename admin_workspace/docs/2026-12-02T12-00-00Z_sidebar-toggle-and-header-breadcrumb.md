# Sidebar toggle and header breadcrumb (2026-12-02)

## Sidebar toggle

The collapse toggle used to be a round chevron (‹/›) floating on the sidebar's right edge. It sat
next to the page title, so people read it as a back button.

It is now a sidebar-panel icon button (a square with a divider and a small arrow) in the brand row:
- **Expanded sidebar:** the toggle is right of the logo.
- **Collapsed sidebar:** the toggle is the only item in that row.

The state is still persisted in `localStorage` (`adminWorkspace.sidebarCollapsed`) and painted
before hydration. ⌘\ / Ctrl+\ also toggles the sidebar. Its labels are the existing
"Collapse sidebar" / "Expand sidebar" strings. The old floating styles and the `collapseToggle`
accent classes were removed, and Ledger styles the button as a flat icon button.

## Header breadcrumb

`useAdminWorkspaceHeaderTitle(title, { parent })` now takes an optional parent
`{ label, to }`:

```ts
useAdminWorkspaceHeaderTitle(() => template.name, {
  parent: { label: 'Email templates', to: '/admin/email-templates' },
})
```

With a parent, the header renders `← Parent / Title`:
- Both the arrow button and the parent label link to `to`. The arrow's label is "Back to <parent>".
- Below 640px only `← Title` shows.
- Without a parent the header is unchanged.
- The breadcrumb also shows in the classic theme, which otherwise has no header title.

New strings for consuming apps' translations: `Breadcrumb` (nav label) and `Back to ` (prefix).

First consumer: the paleologu-com email template editor. Its build-time localization removes the
page's own "Back to templates" button and sets the parent to "Șabloane de e-mail".
