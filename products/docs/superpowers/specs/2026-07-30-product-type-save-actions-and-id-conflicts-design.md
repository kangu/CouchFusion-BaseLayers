# Product Type Save Actions and ID Conflicts Design

## Goal

Make Product Type persistence obvious at the end of long forms and prevent
hidden legacy documents from causing raw CouchDB creation conflicts.

## Root cause

The new Product Type page currently derives IDs such as `product-type-1` from
the supported Product Types returned by the current list endpoint. Unsupported
old-shape documents are intentionally filtered from that list.

When an old document already owns `product_type:product-type-1`, the editor
cannot see that reservation. The admin service reads the document, rejects it
as an embedded current-shape Product Type, treats the save as a creation, and
sends a document without `_rev`. CouchDB then returns `409 conflict`, which
currently escapes as a generic HTTP 500.

The page also exposes persistence only in the page header. Administrators who
finish configuring a long Product Type reach the bottom without a nearby save
action.

## Editor actions

New and saved Product Type pages retain their page-header actions and add a
second action row below `ProductTypeEditor`.

New type actions:

- Cancel
- Save type

Saved type actions:

- Delete type
- Cancel
- Save type

The primary action is named **Save type** at both the top and bottom. While a
request is pending, both copies are disabled and show **Saving…**. Delete and
Cancel follow the existing pending-state rules.

The action row uses the existing `.form-actions` visual vocabulary, remains in
normal document flow, and stacks full-width on mobile. It is not sticky.

Both action copies invoke the same page-owned functions. `ProductTypeEditor`
continues to own form editing only and does not perform API requests.

## Collision-safe new identities

New Product Type drafts receive an immutable opaque ID generated independently
of the visible saved-type list. The browser uses `crypto.randomUUID()` and the
draft helper accepts the generated identity. The default name remains human
readable and the slug continues following the name until manually customized.

Product Type identity is never derived from the editable name or slug. This
keeps renaming safe and makes collisions with hidden legacy documents
negligible.

Tests use explicit deterministic IDs rather than relying on randomness.

## Server conflict contract

Before creating a Product Type, the admin service checks the exact target
document ID:

- If no document exists, creation continues.
- If a valid current-shape Product Type exists, revision-aware update rules
  continue to apply.
- If any unsupported or foreign document already owns the ID, creation stops
  with `PRODUCT_TYPE_ID_CONFLICT: <id>`.

The POST API maps this domain error to HTTP `409 Conflict` with a clear status
message. Raw CouchDB conflict details must not be the normal response for a
known occupied ID.

The client keeps the unsaved configured draft intact and displays the returned
message in the existing inline error area.

## Compatibility

This does not add old-shape Product Type support or data conversion. Old
documents remain ignored by current listings and runtime consumers. They only
reserve their CouchDB document IDs.

Existing current-shape Product Type IDs and routes remain unchanged.

## Testing

- Draft helper tests cover explicit opaque identities and unchanged
  name-to-slug behavior.
- Admin service tests reproduce an unsupported document occupying the target
  ID and expect `PRODUCT_TYPE_ID_CONFLICT`.
- API contract tests cover HTTP 409 mapping.
- Page/component contract tests require top and bottom Save type actions on
  new and edit pages.
- Store tests confirm a failed save does not mutate the local draft.
- Full Products and Orders suites plus the composed consumer build run before
  completion.

