# Products layer

A product catalog and orders for the admin, laid out and named like WooCommerce so that
someone coming from WordPress finds their way without a manual. Admin only for now: there is no public API or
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

Sidebar group **Shop** with two entries, each showing its pages as tabs at the top:
**Products** (All products, Add new product, Categories) and **Orders** (All orders, Add
order). This uses the admin_workspace section options `group` and `fold`. "Add new product" and
"Add order" are marked `tab: "action"`: a coloured button at the right end of the tab bar. In
the ledger theme the list pages show no title row of their own (the header shows "Products" /
"Orders") and every products page spans the full content width; other shells keep the in-page
title and button.

| Screen | Route | WooCommerce equivalent |
| --- | --- | --- |
| All products | `/admin/products` | Products → All Products |
| Add new product | `/admin/products/new` | Products → Add New |
| Edit product | `/admin/products/:id` | Edit product |
| Categories | `/admin/products/categories` | Products → Categories |
| All orders | `/admin/products/orders` | WooCommerce → Orders |
| Add order | `/admin/products/orders/new` | Orders → Add order |
| Edit order | `/admin/products/orders/:number` | Edit order |

- **All products**: status tabs All / Published / Drafts / Trash with counts, category filter,
  search by name, SKU or GTIN/ISBN; columns image, name (Edit, Trash or Restore, Delete permanently),
  status (Published / Draft / Trash badge), SKU,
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

## Orders

Orders sell the products of this layer. Each line points at a product (or one variation) and
keeps a copy of its name, SKU and unit price, so an order still reads correctly after the
product changes or is deleted.

- **Order screen**:
  - **Status header**: the order number, customer, total and dates, the current status as a
    badge, a three-step track (Pending payment → Processing → Completed; On hold shows on the
    middle step, Cancelled and Refunded grey the track out) and **status buttons**, one per move
    that makes sense from the current status (`ORDER_TRANSITIONS` in `utils/order.ts`), each in
    its status's colour with its own icon and what it does to stock ("Takes 3 items from stock",
    "Puts 2 items back in stock"). A button saves the order at once with its new status; Cancel
    and Refund ask first. A new order offers **Create order** (pending payment) and **Create as
    paid** (processing).
  - **Main column**: Items (search the catalog by name or SKU and add lines, edit cost and
    quantity, shipping, totals), Customer (billing and shipping side by side, "Copy billing
    address"), Payment and delivery note.
  - **Side column**: Order notes as a timeline (status, stock and admin notes, each with its own
    icon); **Add note** saves at once. Delete permanently sits below, when allowed.
  - **Save bar**: other edits show a sticky bar (Discard, Update order) once something changed;
    on a new order it holds the two Create buttons.
  - Status colours (`.pa-tone--<status>` in `ProductsAdminPage.vue`) are shared by the order
    list badges and the order screen: pending grey, processing green, on hold amber, completed
    blue, cancelled red, refunded rose.
- **Statuses**: Pending payment, Processing, On hold, Completed, Cancelled, Refunded.
- **Stock**: an order takes its items out of stock while it is **Processing, On hold or
  Completed**, and puts them back when it moves to Pending payment, Cancelled or Refunded.
  Editing the lines of an order that holds stock moves only the difference. Only products and
  variations with *Manage stock?* on are counted. Stock never goes below zero: the save is
  refused with "Not enough stock: N left of …".
- **Order notes** record every status change and every stock movement ("Stock reduced:
  Tricou (TRC-1) 12 → 9"), plus private notes typed by admins (saved with the order).
- **Deleting** an order is only possible while it holds no stock (cancel or refund it first).
- **Linked both ways**: order lines link to their product; the product screen has an *Orders*
  box with the orders that contain it, and the Orders list filters by product
  (`?product=<id>`). The Orders list searches order number, customer, email and product.
- Admin searches (products, orders, the order's product picker) ignore case and diacritics
  (`matchesSearch` in `utils/product.ts`): "prosti" finds "proști".
- Orders are numbered 1, 2, 3, … The currency is the store currency at the time the order was
  created.
- When an order moves stock, the product's revision changes: a product screen opened before
  that refuses to save ("This product changed since you opened it…") instead of overwriting
  the new stock. The admin pages always load fresh data when you navigate to them.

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
order:<00000001>          type "order" (number zero-padded, so _all_docs lists them in order)
_design/products          products_by_slug, products_by_sku, categories_by_slug
```

Orders (`utils/order.ts`): `number`, `status`, `currency`, `paymentMethod`, `billing` /
`shipping` (`firstName`, `lastName`, `company`, `address1`, `address2`, `city`, `state`,
`postcode`, `country`, `email`, `phone` — WooCommerce's names), `customerNote`, `items[]`
(`productId`, `variationId`, `name`, `sku`, `quantity`, `price`, `stockReduced` = units this
line holds out of stock), `shippingTotal`, `notes[]`, `createdAt`, `paidAt`, `completedAt`.

Field names follow WooCommerce's REST API, in camelCase:

| Here | WooCommerce REST |
| --- | --- |
| `name`, `slug`, `status` (`published` / `draft` / `trash`) | `name`, `slug`, `status` (`publish` / `draft` / `trash`) |
| `productType` (`simple` / `variable`) | `type` |
| `featured` | `featured` |
| `virtual` (not shipped; invoiced as a service) | `virtual` |
| `taxClass` (`""` Standard / `reduced-rate` / `zero-rate`) | `tax_class` |
| `description`, `shortDescription` (HTML) | `description`, `short_description` |
| `regularPrice`, `salePrice` (numbers, store currency) | `regular_price`, `sale_price` (strings) |
| `sku`, `manageStock`, `stockQuantity`, `stockStatus` (`instock` / `outofstock` / `onbackorder`) | `sku`, `manage_stock`, `stock_quantity`, `stock_status` |
| `globalUniqueId` (GTIN / UPC / EAN / ISBN) | `global_unique_id` |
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

See the [admin route catalog](admin-route-catalog.md) for page/API integration details,
proxy prefixes and a Caddy deployment example. The [public shop contract](public-shop-api.md)
is separate and does not expose the admin endpoints.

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
| `GET /api/admin/products/orders?status=&search=&product=` | order list + status counts |
| `POST /api/admin/products/orders` | create (takes stock when created as Processing / On hold / Completed) |
| `GET /api/admin/products/orders/:number` | one order |
| `PUT /api/admin/products/orders/:number` | save (body includes `_rev`, optional `newNote`); stock moves with it |
| `DELETE /api/admin/products/orders/:number` | delete permanently (only orders holding no stock) |

The separate `orders` layer (checkout, `/admin/orders/**`, `/api/orders/**`) is unrelated and
does not clash: these routes all sit under `/admin/products` and `/api/admin/products`.

## Tests

From the layers repository: `bunx vitest run --config vitest.config.ts products/tests`.

## Not done yet

Public API, checkout and storefront components; refunds of part of an order, coupons, taxes,
emails to customers; global attributes, a tags page, linked products,
scheduled sales, tax and shipping classes, downloadable / virtual products, CSV import/export,
a shop-manager role.

## Planned payments and courses

The [payments and course-fulfillment design](superpowers/specs/2026-11-14-products-payments-design.md)
separates payment providers into an independent payments layer. Products retains checkout,
orders and fulfillment; a future courses layer handles learning content and enrollment.
See [commerce terminology](../GLOSSARY.md). This architecture is not implemented yet.

## Course checkout integration (sandbox)

`server/utils/products-checkout.ts` owns immutable, server-priced course checkouts. They use
`products_checkout` documents with `checkout:` IDs in the products database, separate from
editable legacy orders so a captured purchase cannot be repriced by an admin order save.
The consumer supplies pricing and fulfillment hooks; the payments layer handles financial state.
Paleologu-com supplies the course bridge. These checkout documents are not yet listed in the
legacy Orders ledger. See `docs/implementation_results/2026-11-14-netopia-happy-path.md`.

## SmartBill invoices

`server/utils/products-smartbill.ts` implements V1 invoice creation, account series/tax lookup
and PDF retrieval. `server/utils/products-invoices.ts` stores one durable invoice job inside
its immutable checkout (no extra product document kind). A revision claim protects issuance;
timeouts/ambiguous responses require manual SmartBill reconciliation. Customer summaries hide
drafts and edit links. The paleologu-com app adds the admin Orders → Invoices tab and PDF proxy.
See the consumer's `docs/smartbill.md` for setup and known limits.

Manual invoices use `products_manual_invoice` documents (same private store, `checkout:` IDs
for the shared invoice ledger). They represent independent financial drafts, not purchases:
no payment, stock or enrollment is fabricated. Admin creation/editing uses revisions; explicit
submission freezes the request and the normal CAS issuance worker sends it once. This separate
kind is necessary for invoices without a checkout. The customer checkout APIs cannot access them.

## Invoices for orders (mixed categories)

Books, course editions and trips are all products here (an edition's price is its
`productId`), so one order — and one invoice — can mix them.

- Products carry WooCommerce's **Tax class** (`taxClass`: Standard / Reduced rate / Zero rate)
  and **Virtual** (`virtual`: not shipped, invoiced as a service). Books: Reduced rate, not
  virtual. Courses and trips: Standard, virtual.
- `orderInvoiceDocument(order, products, actor)` (`server/utils/products-manual-invoice.ts`)
  builds a local invoice draft from an order: billing from the order, one line per item with
  `taxClass` / `isService` from the product, shipping as a "Transport" line (Standard, service),
  `source: {kind:'order', number}` and, for processing/completed orders, `payment: {method, paidAt}`.
  Its id comes from the order number (`orderInvoiceId`), so an order has one invoice;
  `orderInvoiceSave` stores it once and returns the stored one afterwards.
- `manualSmartBillPayload` sends each line with its own VAT (`taxName`/`taxPercentage`, or the
  `reducedTax*` / `zeroTax*` settings) and unit (`measuringUnitName` for services,
  `goodsMeasuringUnitName`, default `buc`, for goods). A final invoice for a paid order records
  the payment (`smartBillPaymentType`: bank transfer → Ordin plata, cash on delivery → Ramburs,
  card → Card, otherwise Alta incasare); drafts carry no payment.
- The order screen shows an invoice button when the app sets `orderInvoicePath` and
  `orderInvoiceApi` in `runtimeConfig.public.products`.
- Tests: `layers/payments/tests/order-invoices.spec.ts`.

Order invoices require an individual billing address in Romania. Editing a paid order's invoice
can correct its details or line descriptions while preserving the total collected.
