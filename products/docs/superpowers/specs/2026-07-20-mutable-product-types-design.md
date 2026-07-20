# Mutable product types design

Date: 2026-07-20
Layer: `products`
Status: approved for planning

## Summary

Product types become directly mutable, immediately available form contracts. The products layer retains reusable fields, reusable fragments, visual categories, sections, placements, and simple/variant commerce modes, but removes draft, publication, and schema-version management entirely.

A user creates a local unsaved type, explicitly adds it from the form, edits it in place, or deletes it when it is unused. There is no separate Publish action and no version history.

## Motivation

The original page exposes a draft/publication workflow intended for immutable schema governance. This makes a basic type creation task confusing:

- **New type** creates only a local draft.
- The type selector remains empty because it lists persisted types.
- The persistence action is visually separated from the form.
- A separate Publish action is required before the type can create products.
- Products retain schema-version pointers that add lifecycle and migration concepts the implementing applications do not need.

The desired model is simpler: every saved product type is current and usable immediately.

## Product type contract

`ProductTypeDocument` is the authoritative current form contract. It contains:

- CouchDB identity and revision.
- Stable type ID.
- Name and slug.
- Commerce mode: `simple` or `variant`.
- Reusable fragment IDs.
- Type-local visual layout.
- Server-resolved current layout.
- Server-resolved current field-definition snapshots.
- Creation and update timestamps.

It does not contain:

- Draft/active/archived status.
- A published-version pointer.
- Publication metadata.

The server resolves fragments, local layout, and field definitions whenever the type is saved. The resolved result is written into the same product-type document in the same CouchDB update. This gives catalog operations one authoritative, atomic contract without a separate schema document.

## Removed schema lifecycle

Remove all production use of:

- `ProductSchemaVersionDocument`.
- `product_schema_version` CouchDB documents.
- `publishedVersion` on product types.
- `schemaVersion` on products and public product responses.
- Schema version views.
- Publish and version-read endpoints.
- Publication services and store actions.
- Active-version state and version loading.
- Schema diff UI tied to published snapshots.
- The `products:schema:publish` capability.

Old `product_schema_version` documents already present in a database are ignored. This change does not automatically delete CouchDB data. New writes and migration jobs do not create version documents.

Existing product documents may contain an unknown `schemaVersion` property. Readers tolerate it during adoption, but new writes and public responses omit it.

## Reusable form authoring remains

The following features remain part of products:

- Reusable typed field definitions.
- Trusted renderer registry.
- Reusable form fragments.
- Visual form categories and sections.
- Field placements and product/SKU scope.
- Product-type-local layout.
- Simple and variant commerce modes.
- Server-side value validation and public-field filtering.

Fields and fragments remain separate reusable documents. They are authoring inputs; the resolved current copies stored on the product type are the catalog validation and rendering contract.

A field or fragment edit does not silently mutate every product type. Referencing types adopt that change when each type is next saved.

## Admin API

Use product-form terminology rather than a schema-publication namespace:

- `GET/POST /api/admin/products/fields`
- `GET/POST /api/admin/products/fragments`
- `GET/POST /api/admin/products/types`
- `PUT/DELETE /api/admin/products/types/:id`

Remove:

- `POST /api/admin/products/schema/types/:id/publish`
- `GET /api/admin/products/schema/types/:id/versions/:version`
- The previous `/api/admin/products/schema/{fields,fragments,types}` routes.

The layer is not yet adopted broadly, so obsolete authoring routes are removed rather than retained as compatibility adapters.

## Type creation and editing interface

### Page actions

The page header contains **New type** only. Saving and deletion are located beside the type form. There is no Publish action.

### Saved type selector

The selector label is **Saved types**.

- With saved types, its placeholder is **Choose a saved type…**.
- Without saved types, it is disabled and reads **No saved types yet**.
- Starting a new type clears the saved selection.
- An unsaved local type is not added to the selector until persistence succeeds.

### Form actions and state

The form displays visible state text:

- **New unsaved type** for a local type without a CouchDB revision.
- **Editing saved type** for a persisted type.

Its contextual actions are:

- **Add type** for a new local type.
- **Save type** for an existing type.
- **Delete type** for an existing unused type.
- **Adding…**, **Saving…**, or **Deleting…** during requests.

After adding, the returned type is selected and immediately available on the new-product page.

### Dynamic slug

For a new local type, its slug follows its name automatically:

- Lowercase output.
- Whitespace and repeated separators become one hyphen.
- Unsupported characters are removed.
- Leading and trailing hyphens are removed.

Automatic synchronization stops when the user manually edits the slug. Starting another new type resets synchronization. Selecting or editing a saved type never derives a new slug implicitly.

## Saving a type

The save service:

1. Validates ID, name, slug, commerce mode, fragment references, and visual layout.
2. Loads referenced fragments and active field definitions.
3. Resolves fragment layouts before the type-local layout.
4. Validates renderer IDs and placement references.
5. Stores the resolved layout and resolved field-definition snapshots on the type.
6. Preserves creation metadata and uses the expected CouchDB revision for updates.
7. Returns the current saved type.

Every successfully saved type is immediately usable. No follow-up transition is required.

If an existing type already has products, changing its commerce mode is rejected with `COMMERCE_MODE_MIGRATION_REQUIRED`. Other form changes overwrite the current contract. Existing dynamic product values remain stored; newly required or changed fields are enforced when a product is next saved.

## Deleting a type

Deletion is explicit and revision-safe.

The server:

1. Loads the type by ID.
2. Verifies the expected CouchDB revision.
3. Queries `products_by_type` for any referencing product.
4. Rejects deletion with `PRODUCT_TYPE_IN_USE` when at least one product references it.
5. Otherwise writes the CouchDB tombstone and removes the type from the admin store.

Deletion never cascades to products, SKUs, inventory, orders, fields, or fragments.

## Catalog behavior

Catalog persistence loads the current product type instead of a published schema version.

Product creation and editing:

- Require an existing saved type.
- Use its current commerce mode.
- Validate product and SKU dynamic values against its resolved current definitions and layout.
- Store no schema-version number.

Public product mapping:

- Uses the current type to filter public dynamic fields.
- Omits schema-version metadata.
- Returns no product when its referenced type no longer exists. Normal type deletion prevents this state.

Product editors load the current type directly. All persisted types appear in the new-product type selector; there is no publication filter.

## Capabilities

Replace schema-oriented permissions with form/type permissions:

- `products:forms:manage` controls reusable fields and fragments.
- `products:types:manage` controls product-type creation, editing, and deletion.

Remove:

- `products:schema:edit`
- `products:schema:publish`

Catalog, inventory, category, and migration capabilities remain unchanged.

Defaults continue to grant every capability to `admin`.

## Legacy orders migration

Legacy migration creates:

- Reusable field definitions.
- A reusable fragment.
- One immediately usable product type containing its resolved current contract.
- Products, default SKUs, aliases, and inventory.

It does not create a schema-version document or put version pointers on products. Migration parity checks continue to validate type identity, product/SKU data, pricing, inventory, aliases, and public output.

## Error and loading states

- Add/save is disabled without an active form or while saving.
- Delete is available only for a persisted type and disabled during deletion.
- Duplicate IDs or slugs are rejected server-side.
- A missing fragment, field, or renderer produces a visible save error.
- Type-in-use and commerce-mode-change errors are surfaced without silently mutating data.
- An empty type collection is explicit rather than represented by a blank dropdown.

## Testing

### Type page

- Empty saved-type state is explicit and disabled.
- New type remains local until **Add type**.
- Name changes generate a slug.
- Manual slug editing stops automatic synchronization.
- Successful add selects the saved type.
- Existing types show **Save type** and **Delete type**.
- No Publish action or version label is rendered.

### Type service and routes

- Save materializes the current resolved contract.
- Save updates the same document revision instead of creating versions.
- Commerce-mode changes are blocked for populated types.
- Delete succeeds for unused types.
- Delete is blocked for referenced types.
- Authoring routes enforce the new capabilities.

### Catalog and migration

- Products validate against the current type.
- Product and public response documents omit schema versions.
- Existing unknown schema-version fields do not break reads.
- Legacy migration writes no schema-version documents.

### Regression boundary

- Products tests.
- Orders compatibility tests.
- Composed Nuxt consumer production build.
- Scoped type-check for changed products/orders/database files.

## Documentation impact

Update the products README, new-app guide, adoption checklist, agent instructions, implementation results, route/capability reference, and legacy migration documentation to describe immediately usable mutable types. Historical implementation specifications remain historical, but the current reference documentation must link to this design as the active contract.

## Scope exclusions

- No type-version history or rollback.
- No draft preview.
- No publication workflow.
- No cascading type deletion.
- No automatic destructive cleanup of old version documents.
- No bulk revalidation/rewrite of existing products when a type changes.
