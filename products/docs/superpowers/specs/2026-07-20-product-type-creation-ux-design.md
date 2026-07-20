# Product type creation UX design

Date: 2026-07-20
Layer: `products`
Status: approved for planning

## Problem

The product-types page currently uses one empty selector and one draft editor for both creation and editing. Clicking **New type** creates an unsaved local draft, but the selector continues to display **Select…** because it lists only persisted types. The only persistence action is labeled **Save draft** in the page header, visually separated from the form. This makes it appear that a type must be selected before it can be created and obscures how the new type is saved.

The slug is initialized once when the local draft is created and does not follow subsequent name edits.

## Intended behavior

New types remain local and unsaved until the user explicitly submits the form. No CouchDB document is created merely by clicking **New type**.

The page distinguishes two modes:

- **Create mode:** an unsaved local product type is being composed.
- **Edit mode:** a persisted product type selected from the saved-types list is being edited.

## Interface design

### Page actions

The page header retains:

- **New type**, which starts a fresh local draft.
- **Publish**, which remains disabled until the type has a persisted revision.

The header-level **Save draft** action is removed.

### Saved type selector

The selector label changes from **Type** to **Saved types** so it is clearly an existing-record navigator rather than a required field in the new-type form.

- With saved types, its placeholder reads **Choose a saved type…**.
- Without saved types, it is disabled and reads **No saved types yet**.
- Starting a new draft clears the saved selection without implying that the draft should appear in the saved list.

### Form state and submission

The sidebar form shows a compact state label:

- **New unsaved type** in create mode.
- **Editing saved type** in edit mode.

The primary submission button sits directly after the type fields and reusable-fragment controls:

- **Create type** in create mode.
- **Save changes** in edit mode.
- **Creating…** or **Saving…** while the request is active.

After successful creation, the returned document becomes the selected saved type, the form switches to edit mode, and publishing becomes available.

### Dynamic slug

For a new draft, the slug is generated from the name as the user types. Generation uses the existing product-type slug conventions: lowercase characters, word separators normalized to hyphens, unsupported characters removed, and leading/trailing separators removed.

Automatic synchronization continues until the user manually edits the slug. A manual slug edit marks the slug as customized, after which later name changes do not overwrite it. Starting another new type resets synchronization. Selecting a saved type never rewrites its slug from its name.

## State model

The page derives create/edit mode from persistence state:

- `draft !== null && !draft._rev` means create mode.
- `draft !== null && draft._rev` means edit mode.
- `draft === null` means no active editor.

A local `slugCustomized` flag tracks whether the slug field has been manually changed during create mode. It resets when a new draft begins or a persisted type is selected.

## Data flow

1. The page loads fields, fragments, and persisted product types.
2. **New type** constructs a local draft and enables automatic slug synchronization.
3. Name input updates the draft name and, while `slugCustomized` is false, its slug.
4. Manual slug input updates the slug and sets `slugCustomized` to true.
5. **Create type** calls the existing `saveType` store action.
6. The store persists through the existing product-type PUT endpoint and inserts the returned document into `productTypes`.
7. The page assigns the saved revision, selects the returned type ID, and enters edit mode.
8. Subsequent submission uses the same API but is labeled **Save changes**.

No server API or persistence contract changes are required.

## Error and disabled states

- Submission is disabled when there is no draft or while a save is running.
- Publishing is disabled when there is no persisted revision or while publishing is running.
- Existing store/API errors continue to propagate through the current admin error handling; this change does not introduce silent persistence.
- An empty saved-types collection is presented as an explicit empty state, not as a blank option list.

## Accessibility

- The saved selector retains an explicit label.
- The create/edit state is visible text rather than color alone.
- Submission labels describe the action and change during progress.
- Native button disabled states prevent duplicate requests.

## Testing

A focused page/component test will verify:

1. An empty workspace renders **No saved types yet** and disables the saved selector.
2. **New type** creates a visibly unsaved local form without adding an option to the saved selector.
3. The form action reads **Create type** for a new draft and is located in the form panel.
4. Editing the name updates the generated slug.
5. Manually editing the slug stops later name changes from overwriting it.
6. A successful save selects the persisted type and changes the action to **Save changes**.
7. **Publish** stays disabled until the draft has a revision.

The existing schema-admin service tests continue to cover server persistence. The products test suite and consumer production build remain the regression boundary.

## Scope

This change is limited to the product-types admin page, its focused tests, and products-layer documentation. It does not alter schema document formats, APIs, publication rules, or other admin pages.
