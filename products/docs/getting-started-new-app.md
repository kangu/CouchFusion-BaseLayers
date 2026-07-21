# Start using the products layer in a new app

This guide integrates the reusable products layer into a new Nuxt application. The layer provides mutable product types, a visual form builder, simple and variant products, SKUs, inventory, storefront categories, admin editing, public APIs, and optional migration from legacy `orders_product` documents.

## 1. Prerequisites

The implementing app should have:

- Nuxt `^3.12.0` or Nuxt 4 and Vue 3.
- Access to the checked-out CouchFusion layers repository.
- A working CouchDB connection through the `database` layer.
- The `auth` and `admin_workspace` layers when the products admin UI is required.
- An app-specific Git branch. Consuming apps are separate repositories and should be adopted, verified, documented, and committed independently.

Use a `dbLoginPrefix` without a trailing hyphen. A prefix of `my-shop` creates the CouchDB database `my-shop-products`.

## 2. Choose the layer composition

If the app uses orders, extend `orders`. It already extends `products`:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  extends: [
    '../layers/admin_workspace',
    '../layers/auth',
    '../layers/orders',
  ],
})
```

If the app does not use orders, extend products directly:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  extends: [
    '../layers/admin_workspace',
    '../layers/auth',
    '../layers/products',
  ],
})
```

Adjust the relative paths for the app repository. Do not extend both `orders` and `products`; the orders layer already provides the products dependency.

## 3. Configure the app

Add the application database prefix and, when needed, product permissions and custom renderer IDs:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  extends: [
    '../layers/admin_workspace',
    '../layers/auth',
    '../layers/orders',
  ],

  runtimeConfig: {
    dbLoginPrefix: 'my-shop',

    products: {
      roleMap: {
        'products:catalog:view': ['admin', 'catalog-editor', 'stock-manager'],
        'products:catalog:edit': ['admin', 'catalog-editor'],
        'products:inventory:edit': ['admin', 'stock-manager'],
        'products:types:manage': ['admin'],
        'products:categories:manage': ['admin', 'catalog-editor'],
        'products:migrations:admin': ['admin'],
      },
      rendererIds: [],
    },

    orders: {
      // Set only while old orders product-write adapters are still used.
      productsTypeId: '',
    },
  },
})
```

Every capability includes `admin`, so `roleMap` may be omitted initially. The
default `product-forms-manager` role is limited to form authoring and the
read-only type summaries needed by that workspace. Server routes enforce these
permissions independently of the visible navigation. Do not configure
`products:forms:manage`: its role names are fixed end-to-end; all other
capability role mappings remain configurable.

The canonical embedded product and stock editor at `/admin/products/:id` is an
administrator-only page. `products:inventory:edit` protects the server inventory
API and consumer-provided stock surfaces; assigning it to `stock-manager` does
not grant that role access to the canonical editor. A non-admin stock surface
must also grant `products:catalog:view` so it can load SKU/inventory aggregates,
as shown above, and must provide its own page/navigation authorization.

Available capabilities are:

- `products:catalog:view`
- `products:catalog:edit`
- `products:inventory:edit`
- `products:forms:manage`
- `products:types:manage`
- `products:categories:manage`
- `products:migrations:admin`

## 4. Configure CouchDB and auth

Supply the values required by the database and auth layers. For local development, a typical `.env` contains:

```dotenv
COUCHDB_URL=http://localhost:5984
COUCHDB_ADMIN_AUTH=<base64-of-username:password>
COUCHDB_COOKIE_SECRET=<long-random-secret>
```

`COUCHDB_ADMIN_AUTH` must be Base64-encoded `username:password`. Do not commit real credentials.

On server startup, the products layer initializes `${dbLoginPrefix}-products` and installs its CouchDB design document. The application should have permission to create/update that database and its design document.

The products layer does not add nested CouchDB `_config` values. If the app stores other environment settings there, use flat keys in `cf_env_<app-slug>`.

## 5. Install, build, and start the app

Use the package manager and scripts defined by the implementing repository. For a Bun-based app, the usual flow is:

```bash
bun install
bun run build
bun run dev
```

Confirm startup initializes `<dbLoginPrefix>-products` without CouchDB errors. Build before migrating or creating production data.

## 6. Verify admin integration

Sign in as a user with the `admin` role, then open:

- `/admin/products` — catalog
- `/admin/products/new` — create a product
- `/admin/products/types` — product types and visual form builder
- `/admin/products/fragments` — reusable form fragments
- `/admin/products/fields` — reusable typed fields
- `/admin/products/categories` — storefront categories
- `/admin/products/migrations` — legacy catalog migration

For automated local browser testing, establish the authenticated cookie first:

```http
POST /api/login-with-password
Content-Type: application/json

{
  "username": "<admin-user>",
  "password": "<password>"
}
```

Navigate to `/admin/products` in the same cookie-preserving browser session. A protected API may intentionally return `404` when the session lacks the required capability.

## 7. Create the first product form

Use this authoring flow: **Fields → Fragments → New type → Add type → New product**.

1. Open **Fields** and create reusable definitions such as description, brand, size, color, material, or weight. Choose the value type, scope, renderer, cardinality, visibility, and options.
2. Open **Fragments** when fields should be shared across multiple product types. Arrange field placements into visual categories and sections.
3. Open **Product types** and click **New type**. The new form is local and unsaved. Its slug follows the name until you manually edit the slug.
4. Attach reusable fragments and add any type-specific categories, sections, and field placements.
5. Click **Add type** beside the form. The saved type is immediately usable. Later edits use **Save type** and overwrite the current type revision-safely.
6. Open **Categories** and create the storefront category tree. Storefront categories are separate from visual form categories.
7. Open **Catalog** and create the first product using the saved type.

There are two commerce modes:

- **Simple product** — the editor manages one embedded default SKU. Use it when the sellable item does not have selectable variants.
- **Product with variants** — the product owns one or more explicit SKUs. Use it for sizes, colors, packages, or other independently priced/stocked variants.

There is no product-type draft, publication, version, preview, or rollback lifecycle. Saving a field or fragment does not silently update types that reference it; open and re-save each referencing type to adopt the reusable change. A type cannot be deleted while products reference it, and a populated type cannot switch commerce mode without an explicit migration.

## 8. Use the storefront API

Canonical public routes are:

```text
GET /api/products
GET /api/products/:slug
GET /api/products/categories
GET /api/products/categories/:slug
```

Example smoke checks:

```bash
curl http://localhost:3000/api/products
curl http://localhost:3000/api/products/categories
curl http://localhost:3000/api/products/<product-slug>
```

New application code should use `/api/products/**` and `/api/admin/products/**`. Routes under `/api/store/products/**` and `/api/orders/products/**` are temporary orders-layer compatibility adapters and return deprecation metadata.

## 9. Add a custom field renderer when needed

Bundled renderer IDs are:

```text
core:text
core:textarea
core:number
core:boolean
core:select
core:multiselect
core:money
core:image
core:sku
```

For an app-specific renderer, first allow its stable ID on the server:

```ts
runtimeConfig: {
  products: {
    rendererIds: ['my-shop:dimension'],
  },
}
```

Then register the trusted Vue component in the app:

```ts
// app/plugins/products-renderers.client.ts
import DimensionField from '~/components/products/DimensionField.vue'

export default defineNuxtPlugin(() => {
  registerProductRenderer('my-shop:dimension', DimensionField)
})
```

Only renderer IDs are stored in CouchDB. Executable Vue components remain trusted application code.

## 10. Integrate orders and inventory

When the app extends `orders`, checkout uses product/SKU snapshots and stock reservations from the products layer. Send a stable `Idempotency-Key` for every checkout attempt and reuse it when retrying the same order:

```http
Idempotency-Key: checkout-<stable-client-generated-id>
```

This prevents duplicate orders and double stock consumption. The persisted order records the product/SKU snapshot and reservation ID.

Inventory is maintained per SKU. Reservation allocation, commit, release, expiry, and recovery are idempotent and checkpointed, but the implementing app should still test its real checkout retry and failure behavior before launch.

## 11. Migrate a legacy orders catalog

Skip this section for a completely new catalog. For an app with legacy `orders_product` documents:

1. Open `/admin/products/migrations`.
2. Run discovery against the app's legacy orders database.
3. Run a dry run and review the source count/signature and generated simple product type, fields, fragment, categories, and sections.
4. Execute only after the dry-run result is accepted.
5. Retry a failed checkpointed job from the migration screen instead of starting an unrelated migration.
6. Verify product count, slugs and aliases, state, descriptions, tags, images, prices, default SKUs, inventory, and public API parity.
7. Move callers to canonical products APIs and record any remaining compatibility-route users.

Migration is deterministic and restartable. It refuses execution if the legacy source changed after review.

## 12. Pre-launch checklist

- [ ] The app references the intended products-layer revision.
- [ ] `dbLoginPrefix` is app-specific and has no trailing hyphen.
- [ ] CouchDB and auth environment values are valid.
- [ ] The production build passes.
- [ ] An authorized user can access every required `/admin/products/**` page.
- [ ] Unauthorized product API access is rejected.
- [ ] At least one product type has been added and is immediately selectable for a new product.
- [ ] A simple or variant product can be created, edited, listed, and fetched publicly.
- [ ] Storefront categories resolve through the canonical API.
- [ ] SKU inventory updates correctly.
- [ ] Checkout retries with the same `Idempotency-Key` do not duplicate orders or consume stock twice.
- [ ] Any legacy migration has passed count, field, price, SKU, stock, and public-response parity checks.
- [ ] The implementing repository records its result in its own `docs/implementation_results` folder.

## Troubleshooting

### Products database is not created

Check `dbLoginPrefix`, CouchDB connectivity, `COUCHDB_ADMIN_AUTH`, and startup logs. The expected database is `<dbLoginPrefix>-products`.

### Products navigation is missing

Confirm the app composes `admin_workspace` and `auth`, the current user has the `admin` role required by the default navigation, and the app has not overridden the products app-config section.

### Admin API returns 404

Protected product routes intentionally hide unauthorized resources. Confirm the `AuthSession` cookie and the relevant capability mapping.

### A field renderer cannot be saved or rendered

For bundled renderers, use an exact `core:*` ID. For a custom renderer, add the same stable ID to `runtimeConfig.products.rendererIds` and register the Vue component in client code.

### A product type cannot change commerce mode

Commerce mode cannot be changed after products populate that type. Create a new type or explicitly migrate the affected catalog.

## Related documentation

- [Products layer reference](README.md)
- [Per-repository adoption checklist](consumer-adoption-checklist.md)
- [Completed implementation summary](implementation_results/2026-07-19-products-layer-complete.md)
