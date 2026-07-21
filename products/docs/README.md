# Products layer

The products layer is the reusable source of truth for product types, form layouts, storefront categories, products, SKUs, and SKU inventory. It supports both simple products (one managed default SKU) and variant products (one or more explicitly managed SKUs), and provides a complete admin workspace under `/admin/products`.

## Composition and configuration

Consume the checked-out layers from the application repository. If the application already extends `orders`, products is included transitively; otherwise extend `products` directly. The application must also supply the auth and admin-workspace layers used by the protected UI.

```ts
export default defineNuxtConfig({
  extends: [
    '../layers/admin_workspace',
    '../layers/auth',
    '../layers/orders',
  ],
  runtimeConfig: {
    dbLoginPrefix: 'my-app',
    products: {
      roleMap: {},
      rendererIds: [],
    },
    orders: {
      // Only needed while legacy orders product write routes are enabled.
      productsTypeId: 'legacy-my-app',
    },
  },
})
```

The database is `${dbLoginPrefix}-products`. CouchDB connection/auth values are supplied by the database layer. When an application needs environment parameters stored in CouchDB `_config`, keep them as flat key/value entries under `cf_env_<app-slug>`; the products layer currently introduces no nested `_config` structure.

## Permissions

Every capability includes `admin` by default. Form authoring additionally grants
`product-forms-manager`, which can use Fields and Form fragments and read the
type summaries those workspaces require. Override capabilities with
`runtimeConfig.products.roleMap`, except `products:forms:manage`: its role names
are intentionally fixed so server authorization, page middleware, and admin
navigation cannot drift.

- `products:catalog:view`
- `products:catalog:edit`
- `products:inventory:edit`
- `products:forms:manage` (fixed: `admin`, `product-forms-manager`)
- `products:types:manage`
- `products:categories:manage`
- `products:migrations:admin`

Server endpoints validate capabilities independently of page middleware. Unauthorized access intentionally resolves as not found.

The stock controls embedded in `/admin/products/:id` are intentionally
administrator-only with the rest of the canonical product editor.
`products:inventory:edit` authorizes the inventory server API for custom
consumer stock surfaces; it does not unlock that page. A non-admin stock role
also needs `products:catalog:view` to load aggregates and a consumer-provided
page/navigation entry.

## Product forms and types

Fields are typed reusable definitions. Fragments organize placements into visual categories and sections. A product type composes fragments plus a local layout and fixes its commerce mode. Saving a type embeds its resolved layout and exact field definitions in that type, making it immediately usable for product editing and validation.

The authoring flow is **Fields → Fragments → New type → Add type → New product**. A new type remains local and unsaved until **Add type** is clicked. Its slug follows the name until the slug is manually customized. Existing types use **Save type** and overwrite their current contract revision-safely. There is no draft, publication, preview, version, or rollback lifecycle.

Saving a reusable field or fragment does not silently change its referencing types. Re-save each referencing type to materialize the latest reusable definitions. Deleting a type is blocked while any product references it. Changing the commerce mode of a populated type is also blocked and requires an explicit catalog migration.

Built-in renderer IDs are `core:text`, `core:textarea`, `core:number`, `core:boolean`, `core:select`, `core:multiselect`, `core:money`, `core:image`, and `core:sku`. A consumer may allow a trusted custom renderer ID through `runtimeConfig.products.rendererIds`, then register its Vue component client-side with `registerProductRenderer(id, component)`. Renderer IDs are data; executable components are never persisted in CouchDB.

## Catalog behavior

- Simple: the product editor shows one embedded default SKU for code, name, state, price, currency, SKU fields, and inventory.
- Variant: the product owns a list of explicitly identified SKUs; one is default for list/storefront presentation.
- Stable commerce fields (name, slug, state, categories, price, currency, SKU identity) remain outside dynamic values.
- Unknown dynamic values survive edits unless an explicit migration removes them.
- Storefront categories are independent of visual form categories/sections.

## HTTP APIs

Canonical public routes:

- `GET /api/products`
- `GET /api/products/:slug`
- `GET /api/products/categories`
- `GET /api/products/categories/:slug`

Canonical admin routes live below `/api/admin/products` and cover catalog CRUD, SKU CRUD, inventory, fields, fragments, mutable types, categories, and migrations.

Product form routes are:

- `GET|POST /api/admin/products/fields`
- `GET|POST /api/admin/products/fragments`
- `GET|POST /api/admin/products/types`
- `PUT|DELETE /api/admin/products/types/:id`

Catalog viewers/editors may read `GET /api/admin/products/types` so the product
editor can render current contracts without granting form/type management.
Mutating type routes still require `products:types:manage`.

The old `/api/store/products/**` and `/api/orders/products/**` routes are temporary orders-layer adapters. They return the former shapes plus `Deprecation: true`, a successor `Link` header, and body metadata. New callers should use canonical routes.

## Migration and recovery

Use `/admin/products/migrations` to discover a flat legacy orders catalog, run a dry run, review its generated app-specific simple type/form, and execute. Migration IDs, products, default SKUs, aliases, and checkpoints are deterministic. Execution is restartable and refuses to proceed when the source signature changed after review. Failed jobs retain cursor, counts, warnings, and per-source errors for retry.

On layer initialization, pre-mutable product type documents are materialized
in place from their current fragments and fields. Legacy version documents are
left untouched and ignored. Re-running legacy catalog migration also overwrites
and verifies its deterministic type scaffold against the current contract.

After migration, verify document count, slug/status, dynamic content, price, default SKU, inventory, and canonical public response parity before switching storefront callers. Cash-on-delivery checkout now reserves SKU inventory, writes the purchase snapshot, and commits or releases the reservation based on persistence outcome. Clients should send a stable `Idempotency-Key` header for retry-safe order identity; the order stores that key and its reservation ID so a retry can finish an interrupted commit.

Inventory documents maintain per-reservation allocations. Reservation transitions claim a target state, checkpoint each processed SKU, and resume without applying an inventory mutation twice after a process or CouchDB write failure.

## Verification

From the layers repository:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
cd products/tests/fixtures/consumer
COUCHDB_ADMIN_AUTH=<fixture-value> COUCHDB_COOKIE_SECRET=<fixture-value> bun run build
```

See [consumer-adoption-checklist.md](consumer-adoption-checklist.md) for the per-repository rollout sequence.

For a complete copy-ready integration walkthrough, see [getting-started-new-app.md](getting-started-new-app.md).
