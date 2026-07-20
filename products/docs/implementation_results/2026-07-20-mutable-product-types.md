# Mutable product types

Date: 2026-07-20

## Outcome

Product form authoring is now centered on mutable product types with an explicit,
simple workflow:

**Fields → Fragments → New type → Add type → New product**

A new type remains local and unsaved until **Add type** is clicked. Its slug
follows its name until the slug is manually customized. A saved type is
immediately usable by the product editor. Editing an existing type uses
**Save type** and overwrites its current contract revision-safely.

## Contract and safety

- Each product type stores its authoring inputs (`fragmentIds`, `localLayout`)
  and its server-materialized current contract (`resolvedLayout`, `definitions`).
- Product and SKU editing, validation, public filtering, and migration use the
  current saved type directly.
- There is no type draft, publication, preview, version, or rollback lifecycle.
- Existing legacy version documents are not deleted; runtime code ignores them.
- Type deletion requires the current revision and fails with
  `PRODUCT_TYPE_IN_USE` when products reference the type.
- A populated type cannot change commerce mode and fails with
  `COMMERCE_MODE_MIGRATION_REQUIRED`.
- Unknown product dynamic values remain preserved unless an explicit migration
  removes them.
- Saving a reusable field or fragment does not silently rewrite referencing
  types. Each referencing type must be re-saved to adopt the change.

## Admin and API integration

The products layer keeps complete editing inside the `admin_workspace` surface:

- `/admin/products/types` for saved-type selection and product form building.
- `/admin/products/fields` and `/admin/products/fragments` for reusable inputs.
- `/admin/products/new` and `/admin/products/:id` for current-type product editing.

Canonical authoring APIs are:

- `GET|POST /api/admin/products/fields`
- `GET|POST /api/admin/products/fragments`
- `GET|POST /api/admin/products/types`
- `PUT|DELETE /api/admin/products/types/:id`

Form management uses `products:forms:manage`; type add/save/delete uses
`products:types:manage`. Server authorization remains independent of visible
admin navigation.

## Migration and cleanup

Legacy catalog migration now creates a fully resolved current type and products
without version metadata. The obsolete publication service, `/schema/**` admin
routes, schema diff component, version route tests, and schema-version CouchDB
view were removed. No destructive cleanup of existing CouchDB data is performed.

## Verification

Focused contract, service, route, component, catalog, migration, boundary, and
database tests were run throughout the change. Final full-suite and composed
consumer-build verification is recorded with the branch handoff.
