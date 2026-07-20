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
- New product creation first claims a permanent product reference through the
  product type's CouchDB revision. Type deletion and commerce-mode changes check
  those references as well as the product view, so concurrent writes conflict
  instead of creating an orphan or mode mismatch.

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
admin navigation. Catalog viewers/editors can list the current type contracts
without receiving either management capability.

## Migration and cleanup

Legacy catalog migration now creates a fully resolved current type and products
without version metadata. Re-running migration overwrites and verifies an older
deterministic type scaffold. Layer initialization materializes pre-change type
documents in place; public reads filter an unmaterialized type and catalog writes
return an explicit contract-missing error if initialization could not upgrade it.
The obsolete publication service, `/schema/**` admin
routes, schema diff component, version route tests, and schema-version CouchDB
view were removed. No destructive cleanup of existing CouchDB data is performed.

## Verification

- `bunx vitest --config vitest.config.ts products/tests orders/tests` passed
  30 files and 95 tests, including the composed Nuxt production build.
- The scoped consumer `nuxt typecheck` reported no `products/**` diagnostics.
  It remains nonzero on inherited `admin_workspace`, `auth`, `database`, and two
  unchanged `orders` diagnostics.
- Independent review found and drove fixes for catalog-only type reads,
  pre-change type materialization, delete/commerce-mode concurrency, and legacy
  scaffold upgrade parity.
- `git diff --check` is part of the final repository-boundary verification.
