# Embedded Product Type Fields Design

**Date:** 2026-07-24
**Status:** Pending written-spec review

## Goal

Simplify Products form authoring so a Product Type directly owns its visual
categories, sections, and fields. Remove standalone Fields and Form Fragments
from the data model, APIs, permissions, and admin workspace.

This is a clean break. Existing `product_field_definition`,
`product_form_fragment`, and old-shape `product_type` documents are not
converted or supported.

Existing Product and SKU documents are not converted either. Consumers
adopting this shape must reset or recreate Products-layer data; an old Product
that references an old-shape Product Type is outside the supported runtime.

## Product Type model

`ProductTypeDocument` is the only form-authoring document:

```ts
interface ProductTypeDocument {
  _id: string;
  _rev?: string;
  type: "product_type";
  id: string;
  name: string;
  slug: string;
  commerceMode: "simple" | "variant";
  form: ProductTypeForm;
  productReferences?: string[];
  createdAt: string;
  updatedAt: string;
}

interface ProductTypeForm {
  categories: ProductTypeFormCategory[];
}

interface ProductTypeFormCategory {
  id: string;
  title: string;
  description: string;
  sections: ProductTypeFormSection[];
}

interface ProductTypeFormSection {
  id: string;
  title: string;
  description: string;
  fields: ProductTypeField[];
}

type ProductCoreFieldType =
  | "text"
  | "textarea"
  | "number"
  | "boolean"
  | "select"
  | "multiselect"
  | "money"
  | "image"
  | "sku";

interface ProductTypeField {
  id: string;
  key: string;
  label: string;
  fieldType: ProductCoreFieldType;
  scope: "product" | "sku";
  required: boolean;
  public: boolean;
  helpText: string;
  width: "full" | "half" | "third";
  visible: boolean;
  options: Array<{ label: string; value: string | number }>;
}
```

Field IDs and keys are stable when a field is reordered or moved between
sections. Keys are unique within one Product Type. Product and SKU values
continue to use stable field IDs as their storage keys.

## Derived core-field behavior

The core field type is the only renderer/value-shape choice shown to authors.
Renderer ID, value type, and cardinality are derived:

| Core field type | Renderer | Value type | Cardinality | Scope rule |
| --- | --- | --- | --- | --- |
| Text | `core:text` | string | one | Product or SKU |
| Textarea | `core:textarea` | string | one | Product or SKU |
| Number | `core:number` | number | one | Product or SKU |
| Boolean | `core:boolean` | boolean | one | Product or SKU |
| Select | `core:select` | string | one | Product or SKU |
| Multi-select | `core:multiselect` | string | many | Product or SKU |
| Money | `core:money` | money | one | Product or SKU |
| Image | `core:image` | image | one | Product or SKU |
| SKU | `core:sku` | string | one | SKU only |

Only the nine bundled core renderers are available. Consumer renderer
registration, `runtimeConfig.products.rendererIds`, renderer discovery, and
custom renderer IDs are removed.

Select and Multi-select fields store explicit options. Other field types must
store an empty options array. The authoring UI does not expose value type,
cardinality, status, default value, or a separate field description.

## Product Type admin experience

The Product Types page remains browse-first:

- a saved Product Type list on the left;
- a read-only overview on the right;
- explicit **New type**, **Edit type**, **Add type**/**Save type**,
  **Cancel editing**, and **Delete type** actions;
- no automatic editable clone when a saved type is selected.

The overview displays name, slug, commerce mode, category count, section
count, and field count. The Fragments metric is removed.

The editor keeps type name, dynamically generated slug, and commerce mode.
Its embedded form builder follows:

1. Add a visual category.
2. Add sections within a category.
3. Choose **Add field** inside a section.
4. Select a bundled core field type.
5. Configure the new field inline.

The inline field editor exposes:

- label and dynamically generated key;
- core field type;
- Product or SKU scope;
- Required and Public controls;
- help text;
- Full, Half, or Third width;
- options for Select and Multi-select only.

Changing the label continues updating a new field's key until the key is
manually customized. Selecting SKU forces SKU scope and disables incompatible
scope choices. Authors can reorder fields, move fields between sections, and
remove fields. All changes belong to the unsaved Product Type working copy.
Only **Add type** or **Save type** persists them; **Cancel editing** discards
the complete working copy.

## Admin workspace and permissions

The Products sidebar contains:

1. Catalog
2. Product types
3. Categories
4. Migrations

The following pages and sidebar entries are removed:

- `/admin/products/fields`
- `/admin/products/fragments`

Product Type form composition is controlled exclusively by
`products:types:manage`. The `products:forms:manage` capability and
`product-forms-manager` role are removed from the Products layer. Product Type
pages remain administrator-only by default.

## Server and persistence

The existing Product Type list, create, update, and delete endpoints remain
the only form-authoring API. A save validates and writes the complete Product
Type document atomically with CouchDB revision conflict protection.

The server validates:

- non-empty Product Type name, slug, and ID;
- supported commerce mode;
- non-empty category IDs unique among categories, section IDs unique among all
  sections, and field IDs unique among all fields in the Product Type;
- non-empty and unique field keys within the Product Type;
- supported core field type;
- valid Product/SKU scope and width;
- SKU fields use SKU scope;
- Select/Multi-select options contain labels and string or numeric values with
  unique values;
- non-select fields have no options.

Type deletion remains blocked while products reference it. Commerce-mode
changes remain blocked for populated types unless an explicit catalog
migration handles the change.

Runtime code derives field metadata from `fieldType`. A pure helper flattens
the embedded form into an ID-keyed field lookup for product validation,
editing, and public mapping. There is no schema resolution or materialization
step and no duplicated authoring/resolved form contract.

Unknown dynamic values on Product and SKU documents remain preserved. The
simplification must not implicitly remove stored values that are absent from
the current type.

## Removed server surface

The following endpoints are deleted, not deprecated:

- `/api/admin/products/fields/**`
- `/api/admin/products/fragments/**`
- `/api/admin/products/renderers`

The following schema entities and services are removed:

- `product_field_definition`
- `product_form_fragment`
- `fragmentIds`
- `localLayout`
- `resolvedLayout`
- `definitions`
- field/fragment CRUD and reference checks;
- schema resolution and legacy materialization;
- field/fragment-specific error normalization;
- custom renderer configuration and discovery.

The CouchDB Products design document indexes only schema entities that remain
supported. Product Type listing accepts only documents with a valid embedded
`form`; old field, fragment, and old-shape type documents are ignored.

## Catalog and public behavior

Product creation, Product editing, SKU editing, public list/detail mapping,
and dynamic-value validation consume the embedded Product Type form directly.
The public catalog route structure and response behavior remain unchanged
except that field metadata is derived from the new Product Type structure.

Simple products continue to persist one default SKU. Variant products continue
to persist explicit SKUs.

## Legacy order migration

The existing legacy order migration feature remains available. Its generated
catalog scaffold contains a Product Type with one embedded form. It does not
create Field or Form Fragment documents.

Migration reports and tests stop expecting `product_field_definition` or
`product_form_fragment` creation counts. This change does not migrate existing
Products-layer schema documents; it only changes what a fresh legacy-order
import generates.

## Error handling

Invalid embedded forms are rejected before persistence with errors that point
to the offending category, section, field, or option. CouchDB revision
conflicts remain explicit. In-use deletion and populated commerce-mode
protections remain explicit.

The editor retains the unsaved working copy after a save error so the author
can correct it. Removed admin routes and APIs are absent and therefore resolve
through the consuming application's normal 404 behavior.

## Verification

Implementation follows test-driven development and covers:

- core field type metadata derivation;
- embedded form validation and flattening;
- Product Type create, update, revision conflict, in-use deletion, and
  commerce-mode protection;
- category, section, and field creation, editing, reordering, moving, and
  removal;
- dynamic label-to-key behavior;
- Select/Multi-select options and SKU scope enforcement;
- product and SKU dynamic-value validation;
- public mapping;
- simplified admin roles, routes, and sidebar;
- legacy migration output;
- removal of obsolete Field/Fragment endpoints and source files;
- full Products and Orders suites;
- the composed consumer Nuxt production build.

Authenticated desktop and mobile QA exercises Product Type authoring with all
nine core field types. QA must not save persistent Product Type or Product
documents.

## Documentation

Products layer documentation, setup guidance, consumer adoption instructions,
and `products/agents.md` are updated to describe:

- the direct **Product Type → embedded fields → Product** authoring flow;
- the four-item Products sidebar;
- `products:types:manage` as the only Product Type authoring capability;
- bundled core field types and their derived behavior;
- the clean-break data model and lack of schema migration.

Historical specifications and implementation-result records remain as history.
Current setup and architecture documentation must not instruct consumers to
use removed pages, roles, endpoints, or document types.

## Non-goals

- Backward compatibility with standalone Field, Form Fragment, or old-shape
  Product Type documents.
- Automatic conversion of existing Products schema documents.
- Custom renderer registration.
- Reusable fields across Product Types.
- Reusable form fragments.
- Draft, publish, version, preview, or rollback lifecycle management.
- Changes to storefront category management, inventory semantics, or the
  public catalog route structure.
