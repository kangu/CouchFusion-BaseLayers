# Products layer

A product catalog for the admin, laid out and named like WooCommerce so that someone coming
from WordPress finds their way without a manual. Admin only for now: there is no public API or
storefront yet.

Why it looks like this: [2026-11-10-woocommerce-design-critique.md](2026-11-10-woocommerce-design-critique.md).

## Adding it to an app

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  extends: [
    '../../layers/admin_workspace',
    '../../layers/auth',
    '../../layers/database',
    '../../layers/imagekit', // optional: image uploads (otherwise paste image URLs)
    '../../layers/products'
  ],
  runtimeConfig: {
    dbLoginPrefix: 'my-app', // data goes to my-app-products
    public: {
      products: { currency: 'RON', locale: 'ro-RO', weightUnit: 'kg', dimensionUnit: 'cm', imageFolder: 'my-app/products' }
    }
  }
})
```

The app needs `@tiptap/vue-3` and `@tiptap/starter-kit` (v3) for the description editor (the
content layer already uses them). Settings can also come from flat keys in the app's
`cf_env_<app>` CouchDB section, e.g. `NUXT_PUBLIC_PRODUCTS_CURRENCY=RON`.

The database and its views are created on the first request; nothing to set up.

## Admin screens

Sidebar section **Products**:

| Screen | Route | WooCommerce equivalent |
| --- | --- | --- |
| All products | `/admin/products` | Products → All Products |
| Add new product | `/admin/products/new` | Products → Add New |
| Edit product | `/admin/products/:id` | Edit product |
| Categories | `/admin/products/categories` | Products → Categories |

- **All products**: status tabs All / Published / Drafts / Trash with counts, category filter,
  search by name or SKU; columns image, name (Edit, Trash or Restore, Delete permanently), SKU,
  stock, price (sale price with the regular one struck through, a range for variable products),
  categories, date.
- **Product screen**: name and slug, description (Visual / Text tabs), **Product data** box
  (Simple / Variable; tabs General, Inventory, Shipping, Attributes, Variations), short
  description, custom fields. Sidebar: Publish (Save draft / Publish / Update, Switch to draft,
  Move to Trash, Featured), categories checklist, tags, product image, gallery.
- **Variable products**: add attributes (Size: S | M | L), tick *Used for variations*, then
  **Generate variations** creates every missing combination (up to 100 at a time). Each variation
  has Enabled, SKU, regular and sale price, Manage stock / quantity or stock status, weight,
  image, description. "Set regular price for all" fills every variation at once.
- **Categories**: form on the left (name, slug, parent, description, thumbnail), list on the
  right with product counts. Deleting a category moves its subcategories up one level; its
  products keep everything else.
- **Trash** works as in WordPress: trashed products cannot be edited until restored (they come
  back as drafts), and only trashed products can be deleted permanently.

## Rules (checked on save)

- A product needs a name. The slug comes from the name when empty, without diacritics, and is
  made unique (`shirt`, `shirt-2`, …). Same for categories.
- Sale price must be lower than the regular price, and needs a regular price.
- SKUs are unique across the shop, variations included.
- With *Manage stock?* on, the stock status follows the quantity (above 0 = In stock).
- A variable product needs an attribute used for variations; each variation needs a value for
  each such attribute, no two variations may have the same values, and an enabled variation
  needs a price. Prices on the product itself are not used for variable products.
- Saving sends the revision the editor loaded; if someone saved in between, the save is refused
  (409) instead of overwriting their changes.
- Errors come back as `{ data: { errors: { "<field path>": "message" } } }` with status 422 and
  are shown next to the fields; the tab holding the first error opens.

## Data

Database `<dbLoginPrefix>-products`, one document per product (variations included) and one
per category. Types and helpers: `utils/product.ts` (`#products/utils/product`).

```text
product:<uuid>            type "product"
product_category:<uuid>   type "product_category"
_design/products          products_by_slug, products_by_sku, categories_by_slug
```

Field names follow WooCommerce's REST API, in camelCase:

| Here | WooCommerce REST |
| --- | --- |
| `name`, `slug`, `status` (`published` / `draft` / `trash`) | `name`, `slug`, `status` (`publish` / `draft` / `trash`) |
| `productType` (`simple` / `variable`) | `type` |
| `featured` | `featured` |
| `description`, `shortDescription` (HTML) | `description`, `short_description` |
| `regularPrice`, `salePrice` (numbers, store currency) | `regular_price`, `sale_price` (strings) |
| `sku`, `manageStock`, `stockQuantity`, `stockStatus` (`instock` / `outofstock` / `onbackorder`) | `sku`, `manage_stock`, `stock_quantity`, `stock_status` |
| `weight`, `dimensions.{length,width,height}` | `weight`, `dimensions` |
| `image`, `gallery` (URLs) | `images[0]`, `images[1…]` |
| `categoryIds`, `tags` (strings) | `categories`, `tags` |
| `attributes[].{name, options, visible, variation}` | `attributes[].{name, options, visible, variation}` |
| `variations[]` (stored in the product) | `/products/<id>/variations` |
| `customFields[].{key, value}` | `meta_data[].{key, value}` |
| `createdAt`, `updatedAt`, `publishedAt` | `date_created`, `date_modified` |

Descriptions are stored as HTML from the editor. Sanitize them (e.g. DOMPurify) when a
storefront renders them.

## Admin API

All routes answer 404 unless the request carries an admin session.

| Method and path | Does |
| --- | --- |
| `GET /api/admin/products?status=&search=&category=` | list (without the long texts) + status counts |
| `POST /api/admin/products` | create |
| `GET /api/admin/products/:id` | one product |
| `PUT /api/admin/products/:id` | save the whole product (body includes `_rev`); also trash / restore |
| `DELETE /api/admin/products/:id` | delete permanently (trashed products only) |
| `GET /api/admin/products/categories` | categories in tree order with `depth` and `count` |
| `POST /api/admin/products/categories` | create |
| `PUT /api/admin/products/categories/:id` | edit |
| `DELETE /api/admin/products/categories/:id` | delete |

## Tests

From the layers repository: `bunx vitest run --config vitest.config.ts products/tests`.

## Not done yet

Public API and storefront components, global attributes, a tags page, linked products,
scheduled sales, tax and shipping classes, downloadable / virtual products, CSV import/export,
a shop-manager role.
