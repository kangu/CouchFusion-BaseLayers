# Sections-only Product Type editor

**Status:** Implemented

## Goal

Simplify Product Type form authoring from visual categories containing sections
to sections containing embedded core fields. Move both Product Type creation and
editing out of the browse page and onto dedicated full-width admin pages.

## Decisions

- `ProductTypeDocument.form` remains the sole product-form contract.
- `ProductTypeForm` becomes `{ sections: ProductTypeFormSection[] }`.
- A section directly owns its ordered embedded fields.
- Visual form categories are removed from active types, builders, runtime
  rendering, validation, migrations, tests, and current documentation.
- Storefront product categories remain unchanged and independent.
- This is a clean break. Category-shaped Product Types are unsupported and no
  compatibility reader or conversion path is added.
- Historical specifications and implementation results remain unchanged as
  historical records.

## Admin routes and behavior

### Product Types overview

`/admin/products/types` is browse-only:

- show the saved Product Type list;
- automatically select the first available type;
- show a read-only overview of the selected type;
- summarize section and field counts;
- expose **New type**, **Edit type**, and deletion where appropriate;
- never create an editable clone merely by selecting a list item.

### New Product Type

`/admin/products/types/new` is a dedicated full-width editor:

- create an unsaved local Product Type copy;
- keep name-to-slug generation active until the slug is manually edited;
- edit commerce mode, sections, and embedded fields;
- persist only through **Add type**;
- return to the saved type overview after success;
- discard the entire working copy on cancel.

### Edit Product Type

`/admin/products/types/:id/edit` is a dedicated full-width editor:

- load the saved Product Type by route ID;
- create an isolated editable copy;
- retain revision-aware conflict handling;
- persist through **Save type**;
- support deletion with existing reference protection;
- return to the overview after save, delete, or cancel;
- show a clear not-found state when the route ID does not resolve.

Both editor routes use the existing protected admin workspace layout and
`products:types:manage` server capability. The editor canvas uses the full
content width rather than sharing space with the saved-type list.

## Form model

```ts
interface ProductTypeForm {
  sections: ProductTypeFormSection[];
}

interface ProductTypeFormSection {
  id: string;
  title: string;
  description: string;
  fields: ProductTypeField[];
}
```

Section IDs and field IDs remain stable and unique within a Product Type. Field
keys remain unique across the entire Product Type.

The builder supports:

- adding, editing, removing, and reordering sections;
- adding all nine bundled core field types;
- editing field label, key, type, scope, required/public/visible flags, help
  text, width, and string-valued options;
- reordering fields within a section;
- moving fields between sections;
- automatic label-to-key generation until the key is manually customized;
- forced SKU scope for SKU fields.

Removing a section removes its contained fields from the unsaved working copy.
Nothing is persisted until the page-level save action succeeds.

## Runtime behavior

Runtime consumers flatten `form.sections[].fields[]`:

- product fields render inside their owning sections;
- SKU fields are collected by scope across all sections for simple and variant
  SKU editors;
- validation and public mapping use the same embedded fields;
- unknown stored dynamic values continue to be preserved;
- public route response shapes remain unchanged.

## Persistence and migration

Existing Product Type CRUD endpoints stay revision-aware and atomic. Validation
accepts only the sections-only form shape. CouchDB views continue to recognize
Product Types by the presence of a valid current `form`.

Legacy order migration creates one sections-only embedded Product Type without
standalone field, fragment, or visual-category documents.

## Error handling

- Invalid forms fail with the existing `INVALID_PRODUCT_TYPE_FORM` prefix and
  section- or field-specific details.
- Missing edit-route types show an explicit not-found state and a route back to
  the Product Types overview.
- Save conflicts, slug conflicts, commerce-mode protection, deletion
  protection, and API errors remain visible in the editor without discarding
  the working copy.
- Controls are disabled while save or delete operations are in progress.

## Testing and verification

Implementation follows test-driven development:

- update type and validation tests for the sections-only contract;
- cover section and field creation, editing, removal, movement, and ordering;
- cover browse-only overview behavior and section/field summaries;
- cover dedicated new and edit route loading, saving, cancellation, deletion,
  and not-found behavior;
- update runtime product/SKU rendering, public mapping, persistence, database
  view, and legacy migration tests;
- verify current documentation and active source no longer reference visual
  form categories;
- run the complete Products and Orders Vitest suites and composed consumer
  production build;
- authenticate to the `radu / sirius` consumer and verify desktop
  `1440×1000` and mobile `390×844`;
- cancel or remove QA data so no test Product Type or Product remains persisted.
