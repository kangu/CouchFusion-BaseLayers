# Start using the Products layer in a new app

This guide adds the Products layer to a Nuxt 3 or Nuxt 4 application. The
result includes embedded Product Type forms, simple and variant products,
SKUs, inventory, storefront categories, protected admin editing, public APIs,
and optional migration from legacy orders catalogs.

## 1. Prerequisites

The implementing app needs:

- Nuxt 3/4 and Vue 3;
- access to the checked-out layers repository;
- CouchDB through the database layer;
- `auth` and `admin_workspace` when the Products admin UI is used;
- an app-specific branch in its own consuming repository.

Use a `dbLoginPrefix` without a trailing hyphen. `my-shop` creates
`my-shop-products`.

## 2. Compose the layers

If the app uses orders, extend `orders`; it already extends Products:

```ts
export default defineNuxtConfig({
  extends: [
    "../layers/admin_workspace",
    "../layers/auth",
    "../layers/orders",
  ],
})
```

Otherwise extend Products directly:

```ts
export default defineNuxtConfig({
  extends: [
    "../layers/admin_workspace",
    "../layers/auth",
    "../layers/products",
  ],
})
```

Adjust paths for the consuming repository. Do not extend both `orders` and
`products`.

## 3. Configure the app

```ts
export default defineNuxtConfig({
  runtimeConfig: {
    dbLoginPrefix: "my-shop",
    products: {
      roleMap: {
        "products:catalog:view": ["admin", "catalog-editor", "stock-manager"],
        "products:catalog:edit": ["admin", "catalog-editor"],
        "products:inventory:edit": ["admin", "stock-manager"],
        "products:types:manage": ["admin"],
        "products:categories:manage": ["admin", "catalog-editor"],
        "products:migrations:admin": ["admin"],
      },
    },
    orders: {
      // Set only while old orders product-write adapters are used.
      productsTypeId: "",
    },
  },
})
```

The default role for every Products capability is `admin`, so the complete
`roleMap` can be omitted initially. Product Type form composition is governed
only by `products:types:manage`.

Available capabilities:

- `products:catalog:view`
- `products:catalog:edit`
- `products:inventory:edit`
- `products:types:manage`
- `products:categories:manage`
- `products:migrations:admin`

The canonical product editor remains administrator-only. A custom stock page
for another role must grant `products:inventory:edit`,
`products:catalog:view`, and matching consumer navigation/page access.

## 4. Configure CouchDB and authentication

A typical development environment provides:

```dotenv
COUCHDB_URL=http://localhost:5984
COUCHDB_ADMIN_AUTH=<base64-username-and-password>
COUCHDB_COOKIE_SECRET=<long-random-secret>
```

Do not commit real credentials. On startup, the layer initializes
`${dbLoginPrefix}-products` and its design document.

Products does not add nested CouchDB `_config` values. Keep other app
environment settings as flat keys in `cf_env_<app-slug>`.

## 5. Build and start

Use the consuming repository's scripts. For a Bun app:

```bash
bun install
bun run build
bun run dev
```

Confirm startup initializes the Products database without CouchDB errors.

## 6. Verify admin integration

Sign in with an `admin` user and verify:

- `/admin/products` — catalog
- `/admin/products/new` — create a product
- `/admin/products/types` — Product Type list and read-only overview
- `/admin/products/types/new` — full-width Product Type creation
- `/admin/products/types/:id/edit` — full-width Product Type editing
- `/admin/products/categories` — storefront categories
- `/admin/products/migrations` — legacy migration

For automated local QA, create the authenticated cookie in the browser context:

```http
POST /api/login-with-password
Content-Type: application/json

{
  "username": "<admin-user>",
  "password": "<password>"
}
```

Then navigate in the same cookie-preserving context. Protected APIs may return
`404` when the session lacks the required capability.

## 7. Create the first Product Type

1. Open **Product types** and click **New type**.
2. Enter its name. The slug follows the name until you manually customize it.
3. Choose **Simple / one SKU** or **Product with SKUs**.
4. Add one or more sections.
5. Click **Add field** in a section. The new field starts as Text.
6. Change its core type when needed, then configure the field label/key,
   Product or SKU scope, Required/Public/Visible flags, help text, and
   Full/Half/Third width.
7. For Select or Multi-select, add string-valued options.
8. Reorder fields or move them between sections as needed.
9. Click **Save type** at the top or bottom of the form. Until then, the
   complete type remains local and unsaved.
10. Create storefront categories separately, then create the first Product.

The nine field types are Text, Textarea, Number, Boolean, Select,
Multi-select, Money, Image, and SKU. Renderer, value shape, and cardinality are
derived automatically. SKU fields always use SKU scope.

Selecting a saved type shows its read-only overview. Use **Edit type** to open
its dedicated full-width workspace and create an isolated working copy,
**Save type** to overwrite the current revision, or **Cancel** to discard all
local changes.

New Product Types use opaque immutable IDs, independent from their editable
name and slug. An occupied ID is returned as HTTP 409 and the local configured
form remains available for retry.

There is no draft, publish, version, preview, or rollback lifecycle. A type
cannot be deleted while Products reference it, and a populated type cannot
change commerce mode without an explicit migration.

## 8. Create Products and SKUs

- **Simple product:** the editor manages one default SKU with price, currency,
  code, status, SKU-scoped fields, and inventory.
- **Product with SKUs:** add explicit variants with independent identity,
  dynamic values, pricing, state, and stock.

Product and SKU dynamic values are keyed by embedded field ID. Removing a field
from a Product Type does not silently delete unknown stored values.

## 9. Use the public API

```text
GET /api/products
GET /api/products/:slug
GET /api/products/categories
GET /api/products/categories/:slug
```

New code should use `/api/products/**` and `/api/admin/products/**`.
`/api/store/products/**` and `/api/orders/products/**` are temporary
orders-layer adapters with deprecation metadata.

## 10. Integrate orders and inventory

Checkout uses Product/SKU snapshots and inventory reservations. Send and reuse
a stable idempotency key when retrying the same purchase:

```http
Idempotency-Key: checkout-<stable-client-id>
```

Test reservation, commit, release, expiry, and retry behavior in the real
consumer before launch.

## 11. Migrate a legacy orders catalog

Skip this for a new catalog. For legacy `orders_product` documents:

1. Open `/admin/products/migrations`.
2. Discover the legacy orders database.
3. Run and review the dry run and source signature.
4. Execute the checkpointed migration.
5. Verify Product count, slugs/aliases, status, content values, prices, default
   SKUs, inventory, and public responses.

A fresh import generates one embedded Product Type. It does not create Fields
or Form Fragments. The migration is deterministic and restartable and refuses
execution if its source changed after review.

## 12. Clean-break data requirement

Do not point this layer at a Products database containing old standalone Field,
Form Fragment, category-shaped or other old-shape Product Type, Product, or SKU
documents. There is no automatic conversion or compatibility reader. Reset or
recreate Products data before adopting the embedded model.

This requirement applies to Products-layer data, not the legacy orders source
used by the migration workflow.

## 13. Pre-launch checklist

- [ ] The app references the intended Products-layer revision.
- [ ] The production build passes.
- [ ] CouchDB and auth settings are valid.
- [ ] Products navigation contains Catalog, Product types, Categories, and
      Migrations.
- [ ] An authorized user can add and edit an embedded Product Type.
- [ ] All required core field types render correctly.
- [ ] A simple or variant Product can be created and fetched publicly.
- [ ] SKU inventory and checkout retries behave correctly.
- [ ] Any legacy migration passes count, content, price, SKU, stock, and public
      response parity.
- [ ] The consuming repository records its result under
      `docs/implementation_results`.

## Troubleshooting

### The Products database is not created

Check `dbLoginPrefix`, CouchDB connectivity, `COUCHDB_ADMIN_AUTH`, and startup
logs.

### Products navigation is missing

Confirm the app composes `admin_workspace` and `auth`, and the user has the
configured role.

### Admin APIs return 404

Protected Products routes intentionally hide unauthorized resources. Check the
`AuthSession` cookie and capability map.

### An existing Product Type does not appear

Old-shape types are unsupported and ignored. Reset/recreate the Products
database and add embedded Product Types.

### Commerce mode cannot change

Create a new type or explicitly migrate the populated catalog.

## Related documentation

- [Products reference](README.md)
- [Consumer adoption checklist](consumer-adoption-checklist.md)
