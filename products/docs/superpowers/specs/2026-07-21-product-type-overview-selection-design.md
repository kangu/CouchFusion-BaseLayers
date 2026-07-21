# Product Type Overview and Explicit Editing Design

Date: 2026-07-21

## Goal

Replace the ambiguous saved-type dropdown with a master-detail interface that
automatically presents a useful read-only overview while requiring an explicit
action before a saved product type becomes editable.

## Root cause

Saved types load asynchronously. The native select can visually fall onto its
first populated option without emitting a change event, while the page-level
editable draft remains `null`. The control therefore appears to contain a
selection even though the right-hand editor correctly reports that no type is
selected.

## Interaction model

The left panel renders saved types as a vertical list of buttons. Each item
shows the type name and commerce mode. After workspace loading, the page selects
the first saved type for viewing. Clicking another item changes the overview.
The selected item has a clear visual state and exposes `aria-current="true"`.

Selection is distinct from editing:

- Selecting a saved type displays its summary without creating an editable clone.
- **Edit type** explicitly creates an isolated editable copy and opens the form builder.
- **Cancel editing** discards the isolated copy and returns to the selected type summary.
- **Save type** persists the editable copy and returns to the updated summary.
- **Delete type** is available only while editing an existing saved type.
- **New type** opens a new unsaved editable form immediately and clears the saved selection.
- Saved-type list items are disabled while a draft is open, preventing an
  accidental selection change from silently discarding unsaved edits.

## Summary panel

The read-only right panel shows:

- name;
- slug;
- commerce mode;
- reusable fragment count;
- resolved visual category count;
- resolved section count;
- resolved field count.

The summary uses the saved type contract, including `resolvedLayout` and
`definitions`. It does not render or mutate the form builder.

## State ownership

The product-types page owns three separate pieces of state:

- `selectedTypeId`: the saved type currently shown in the overview;
- `draft`: the isolated editable type, or `null` while browsing summaries;
- the existing error/busy state supplied by the store.

The page selects the first type after `loadWorkspace()` resolves. The
`ProductTypeEditor` receives the selected type and editable draft separately,
emits selection and editing actions, and never silently turns a selection into
an editable object.

After saving, the selected ID points to the saved response and the component
returns to summary mode. After deleting, the page selects the first remaining
type, or shows the empty state when none remain.

## Visual treatment and accessibility

The interface keeps the existing editorial catalog-studio styling. Saved types
become compact, full-width list items separated by fine rules. The selected item
uses the existing orange proofing accent and dark text treatment. Buttons keep
visible focus styles and expose their selection state semantically.

The right-side summary uses the existing warm paper surface, prominent type
name, commerce-mode badge, and a compact metric grid. On narrow screens, the
list stacks above the overview/editor without changing the interaction model.

## Empty and transition states

- No saved types and no draft: show “No saved types yet” and the existing empty panel.
- Saved types loading: do not manufacture a selection until loading resolves.
- New unsaved type: show the form builder with **Add type** and **Cancel editing**.
- Saved type editing: show the form builder with **Save type**, **Delete type**, and **Cancel editing**.
- Save/delete failure: retain the draft and display the existing form error.

## Testing

Component tests cover:

- saved types render as list buttons rather than a select;
- selecting a list item emits its stable type ID;
- summary mode renders the requested metadata and no form builder;
- **Edit type** emits an explicit edit action;
- editing mode renders the form builder and appropriate controls.

Page/state tests cover automatic first-type overview selection after loading,
cancel behavior, save-to-summary transition, and selection of the next remaining
type after deletion. The complete products and orders suite, including the
composed Nuxt build contract, remains the final verification gate.
