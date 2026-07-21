# Product type overview and explicit editing

Date: 2026-07-21

## Outcome

The product-types admin page now opens as a read-only master-detail browser.
Saved types appear as a vertical item list, the first saved type is selected
automatically after workspace loading, and the right panel displays summary
information instead of silently constructing an editable form.

The summary includes the saved type's name, slug, commerce mode, reusable
fragment count, resolved category count, resolved section count, and resolved
field count.

## Explicit editing workflow

- Selecting a list item changes only the read-only overview.
- **Edit type** creates an isolated editable copy and opens the form builder.
- **Cancel editing** discards that copy and returns to the overview.
- **Save type** returns to the updated overview after persistence.
- **Delete type** remains available only for an existing editable type.
- **New type** opens an unsaved form directly.
- Saved-type navigation is disabled while editing to prevent silent loss of changes.
- The page-level **New type** action is also disabled while editing, saving, or
  deleting, so it cannot replace a draft or race an in-flight mutation.

## Root causes addressed

The previous native select was populated asynchronously. A browser could
visually display its first option without emitting a change event, leaving the
page draft empty and the right panel at “No type selected.” Replacing the select
with explicit buttons removes that ambiguous browser-controlled state.

Live testing also exposed that Pinia supplies reactive proxies and the browser's
`structuredClone()` cannot clone a proxy. The edit boundary now unwraps the
selected type with Vue's `toRaw()` before creating the isolated structured clone.
A regression test verifies that editing the clone does not mutate the reactive
saved source.

## Verification

- Focused selection and component tests: 2 files, 12 tests passed.
- Complete products and orders suite: 31 files, 104 tests passed.
- The complete suite includes the composed Nuxt production build contract.
- Authenticated browser verification at `/admin/products/types` confirmed:
  - the first type appears automatically in summary mode;
  - **Edit type** opens its populated form;
  - saved navigation is locked while editing;
  - **New type** is locked while editing;
  - **Cancel editing** restores the summary;
  - no page error occurs during the interaction.
- `git diff --check` completed without whitespace errors.
