# Products layer

The Products layer provides type-driven product and SKU catalogs, embedded
product-form authoring, storefront categories, inventory reservations, admin
editing, public APIs, and optional migration from legacy `orders_product`
documents.

## Composition

Consume `orders` when the app needs checkout support; it already extends
Products. Otherwise extend Products directly. Protected admin pages also
require the app's `auth` and `admin_workspace` layers.

```ts
export default defineNuxtConfig({
  extends: [
    "../layers/admin_workspace",
    "../layers/auth",
    "../layers/orders",
  ],
  runtimeConfig: {
    dbLoginPrefix: "my-app",
    products: {
      roleMap: {},
    },
    orders: {
      // Only while legacy orders product-write adapters remain enabled.
      productsTypeId: "legacy-my-app",
    },
  },
})
```

Products data is stored in `${dbLoginPrefix}-products`. CouchDB connection
settings come from the database layer. Application environment values stored
in CouchDB `_config` remain flat entries under `cf_env_<app-slug>`.

## Product Types and embedded fields

`ProductTypeDocument.form` is the complete product-form contract:

```text
Product Type
└── sections
    └── embedded fields
```

Product Types do not reference reusable Fields or Form Fragments. Each embedded
field owns its label, stable ID and key, core type, Product/SKU scope,
Required/Public/Visible flags, help text, width, and optional select values.
Sections are intentionally minimal ordered containers with a title and fields;
they do not own guidance or description copy.

Authors choose one of nine bundled core types:

- Text
- Textarea
- Number
- Boolean
- Select
- Multi-select
- Money
- Image
- SKU

Renderer, value type, and cardinality are derived from the core type. Custom
renderer registration is not supported. Select and Multi-select option values
are strings.

The authoring flow is **Product types → New type → sections → fields → Save
type → New product**. New types remain unsaved until **Save type** is clicked.
Each section exposes one **Add field** action that creates a Text field; its
core type can then be changed inside the new field card.
Selecting a saved type shows its read-only overview; **Edit type** opens a
dedicated full-width editor. Existing types use **Save type**, overwriting the
current CouchDB revision. There is no draft, publication, version, preview, or
rollback lifecycle.

New and saved type editors expose the same **Save type** action in the page
header and below the form. New types receive opaque immutable IDs; names and
slugs remain human-editable. If any unsupported legacy document already owns a
target ID, the mutation returns HTTP 409 without overwriting that document.

Deleting a referenced Product Type is blocked. Changing the commerce mode of a
populated type also requires an explicit catalog migration.

## Commerce behavior

- **Simple product:** one managed default SKU for code, name, state, price,
  currency, SKU-scoped fields, and inventory.
- **Variant product:** one or more explicit SKUs, with one default for catalog
  presentation.
- Stable commerce values remain outside dynamic `values`.
- Dynamic Product and SKU values are stored by stable embedded field ID.
- Unknown dynamic values survive edits unless an explicit migration removes
  them.
- Storefront categories are independent from embedded Product Type sections.

## Admin workspace

The Products sidebar contains:

- Catalog — `/admin/products`
- Product type overview — `/admin/products/types`
- New Product Type — `/admin/products/types/new`
- Edit Product Type — `/admin/products/types/:id/edit`
- Categories — `/admin/products/categories`
- Migrations — `/admin/products/migrations`

The Product Type overview is browse-only. Selecting a saved type never creates
an editable clone. **New type** and **Edit type** open dedicated full-width
pages, where saving persists the whole embedded form atomically and canceling
discards the isolated working copy.

## Permissions

Every capability includes `admin` by default and can be overridden with
`runtimeConfig.products.roleMap`:

- `products:catalog:view`
- `products:catalog:edit`
- `products:inventory:edit`
- `products:types:manage`
- `products:categories:manage`
- `products:migrations:admin`

Server routes enforce capabilities independently from page middleware.
Unauthorized access intentionally resolves as not found. The canonical product
and inventory editor remains administrator-only; custom inventory surfaces
must grant both inventory and catalog-view access as needed.

## HTTP APIs

Canonical public routes:

- `GET /api/products`
- `GET /api/products/:slug`
- `GET /api/products/categories`
- `GET /api/products/categories/:slug`

Product Type authoring routes:

- `GET|POST /api/admin/products/types`
- `PUT|DELETE /api/admin/products/types/:id`

Other canonical admin routes under `/api/admin/products` cover products, SKUs,
inventory, storefront categories, and migrations. There are no standalone
Field, Form Fragment, renderer-discovery, or schema-lifecycle endpoints.

The orders layer temporarily owns deprecated `/api/store/products/**` and
`/api/orders/products/**` compatibility adapters. New callers should use the
canonical routes.

## Clean-break adoption

The embedded form model is intentionally incompatible with the removed
standalone field/fragment documents, category-shaped Product Type forms, and
other old-shape Product Type documents.
Existing Products-layer Product and SKU data is also not converted. A
consuming app must reset or recreate its Products database when adopting this
model.

This clean break does not affect the legacy orders migration feature. A fresh
legacy migration creates one embedded Product Type plus mapped Products,
default SKUs, and inventory documents. It never creates standalone form
documents.

## Verification

From the layers repository:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
```

The suite includes the composed consumer production build. See
[getting-started-new-app.md](getting-started-new-app.md) for a complete
integration walkthrough and
[consumer-adoption-checklist.md](consumer-adoption-checklist.md) for the
per-repository rollout.
