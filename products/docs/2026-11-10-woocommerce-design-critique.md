# Products layer — design critique (WooCommerce point of view)

Date: 2026-11-10. Reviewed: the `products-layer` branch of the layers repository as of commit
`ff8fb97` (2026-07-30; never merged into `main`). The simplified layer replaces it on the same
branch; the earlier version stays in the branch history at `ff8fb97`. Reader in mind: someone who has run a shop on
WordPress + WooCommerce and now opens this admin for the first time.

## Summary

The branch version is a well-tested commerce engine (≈6,700 lines of source in 83 files, 26 API
routes, 3,500 lines of tests), but it is built around ideas a WooCommerce user has never had to
think about. Before they can add a single product they must design a form schema. The words on
screen ("Product type", "commerce mode", "SKU scope", "embedded field", "catalog studio") are
new to them, the fields they expect (description, sale price, stock, weight, gallery, tags) are
not there unless they build them, and the data is spread over seven CouchDB document kinds.

The rewrite keeps the good parts (CouchDB storage, categories tree, admin-only APIs that answer
404, simple vs. variable products) and drops everything a WooCommerce user would not miss.

## What a WooCommerce user expects

| WooCommerce | Where it lives |
| --- | --- |
| Products → All Products, Add New, Categories, Tags | sidebar menu |
| List with Image, Name, SKU, Stock, Price, Categories, Date; tabs All / Published / Drafts / Trash; search | All Products |
| Title, permalink, description (visual editor), short description | product screen, main column |
| "Product data" box: Simple / Variable dropdown, tabs General, Inventory, Shipping, Attributes, Variations | product screen, main column |
| Regular price + Sale price, store-wide currency | General tab |
| SKU, Manage stock?, Stock quantity, Stock status | Inventory tab |
| Weight, Length × Width × Height | Shipping tab |
| Attributes (Color: Red \| Blue), "Used for variations", then "Generate variations" | Attributes / Variations tabs |
| Publish box, Categories checklist, Tags, Product image, Product gallery | product screen, sidebar |
| Custom fields (key / value) | below the editor |

## Findings

### 1. A schema has to be designed before the first product (blocker)
`/admin/products/new` opens with "Choose a saved product type". With no types, nothing can be
created. A type is a form builder: sections, then fields with core type, Product/SKU scope,
Required/Public/Visible flags, width and help text. This is closer to building an ACF field
group than to adding a product, and it is mandatory. WooCommerce ships one fixed, complete
product screen and treats extra fields as optional add-ons.

**Change:** no product types. Every product has the WooCommerce fields built in. Extra data goes
in a simple key/value **Custom fields** list, the way WordPress does it.

### 2. The basic product fields are missing
Out of the box a product has only name, slug, status and categories, and its SKU has code, name,
status, price and currency. Description, short description, images, sale price, stock status,
weight, dimensions and tags do not exist unless an administrator builds them as dynamic fields,
and then each app names them differently, so no shared storefront code can rely on them.

**Change:** fixed, named fields that mirror WooCommerce's own (`regularPrice`, `salePrice`,
`sku`, `manageStock`, `stockQuantity`, `stockStatus`, `weight`, `dimensions`, `image`,
`gallery`, `tags`, `shortDescription`, …). A mapping table to the WooCommerce REST names is in
the README, which also makes a later CSV/REST import straightforward.

### 3. "Commerce mode" is fixed per type instead of chosen per product
Simple vs. variant is decided on the product type and cannot change once products use it. In
WooCommerce it is the dropdown at the top of the Product data box, chosen (and changed) per
product.

**Change:** a `Simple product` / `Variable product` dropdown on each product.

### 4. Variants are SKUs, not attribute combinations
Variant products are a hand-made list of SKUs with dynamic SKU-scoped fields. There is no notion
of attributes (Color, Size) and no way to generate the combinations. A WooCommerce user thinks
"add attribute Size: S | M | L, tick *Used for variations*, click *Generate variations*".

**Change:** per-product attributes (name + values, *Visible on the product page*, *Used for
variations*), a **Generate variations** button that adds every missing combination, and a
variation list with its own SKU, prices, stock, weight and image. Global attributes (Products →
Attributes) are left out to keep it small.

### 5. One product is spread over many documents
A product is stored as a `product` document, one `product_sku` per sellable unit, one
`product_inventory` per SKU, plus `product_type` "claim" references, `product_stock_reservation`
and `product_migration` documents, 15 views, bulk writes and partial-failure handling. All of
this to save one form.

**Change:** one CouchDB document per product (variations included), one per category. Saving is
a single revision-checked `PUT`.

### 6. Statuses do not match WordPress
Products and SKUs each have `draft | active | archived`. WordPress users know *Published*,
*Draft* and *Trash* (with Restore and Delete permanently), and stock is a separate thing
(*In stock / Out of stock / On backorder*).

**Change:** product status `published | draft | trash`; a separate stock status; variations have
a single *Enabled* switch.

### 7. Currency is typed on every SKU, and there is no sale price
Each SKU carries its own three-letter currency. WooCommerce has one store currency (Settings →
General) and two prices per product: regular and sale.

**Change:** `runtimeConfig.public.products.currency` (default `EUR`, flat key
`NUXT_PUBLIC_PRODUCTS_CURRENCY` in `cf_env_<app>`), plus regular and sale price, with the rule
"sale price must be lower than the regular price".

### 8. The product list says little
Columns are Product, Mode, Status, Updated. No image, SKU, price or stock; no search, no status
tabs, no trash.

**Change:** WooCommerce's list: thumbnail, name with Edit / Trash / Restore / Delete permanently
links, SKU, stock, price (sale shown struck through, ranges for variable products), categories,
date; status tabs with counts; search by name or SKU; category filter.

### 9. Permissions are a framework
Six capabilities with a configurable role map (`products:catalog:view`, `…:inventory:edit`,
`…:types:manage`, …) and notes on how they combine. Every page still requires `admin`.

**Change:** admins only, pages and APIs alike (404 for anyone else), as in the app's other admin
pages. A shop-manager role can be added later if a site needs one.

### 10. Built-in features that belong elsewhere
Stock reservations with idempotency keys and expiry, a dry-run/checkpointed migration from the
old `orders_product` documents, and deprecated compatibility routes for the orders layer. These
are checkout and migration concerns, not catalog editing.

**Change:** left out, and the `orders` layer is back to its standalone `main` version (on this
branch it had been rewired onto the products engine). The code is in the branch history at
`ff8fb97` if checkout needs it again; for now checkout can decrement `stockQuantity` on the
product document directly.

### 11. Vocabulary
Page copy such as "Catalog control", "One catalog, two commerce modes", "Catalog intake",
"Catalog studio / {typeId}", "Managed sellable unit". A WooCommerce user reads "Products",
"Add new product", "Product data", "Publish".

**Change:** WooCommerce's labels throughout.

### 12. Size of the process docs
Fourteen specs and fourteen plans (≈350 KB) for one layer. Useful as history, hard to use as
documentation. **Change:** one README and one `agents.md`; the history stays in git (`ff8fb97`).

## Kept from the branch

- One CouchDB database per app: `<dbLoginPrefix>-products`.
- Hierarchical storefront categories (name, slug, parent, description, image).
- Admin APIs under `/api/admin/products/**` that answer 404 to anyone who is not an admin.
- Revision checks on save (a stale tab cannot overwrite newer edits).
- Admin pages in the `admin-workspace` layout with a "Products" sidebar section.

## Not done yet (by request: admin only)

- Public read API and storefront components.
- Global attributes, product tags page, linked products (upsells / cross-sells), scheduled sales,
  tax classes, shipping classes, downloadable / virtual products, CSV import/export.
