# Products Layer Design

**Date:** 2026-07-19  
**Status:** Approved design pending written-spec review  
**Target:** `layers/products`  
**Related layers:** `database`, `auth`, `admin_workspace`, `imagekit`, `orders`

## 1. Purpose

Create a reusable Nuxt 3/4 products layer that owns catalog structure, product and SKU data, schema-driven product forms, hierarchical storefront categories, basic inventory, administrative editing, and migration from the product functionality currently embedded in `layers/orders`.

The form system is informed by the Indux implementation in `/Users/radu/Projects/indux/admin-backend/kktor-indux/src`, but replaces its name-based and aggregate-document configuration model with stable identifiers, modular CouchDB documents, immutable published schemas, and first-class form layout metadata.

## 2. Existing-system findings

### 2.1 CouchFusion orders layer

The current `orders` layer owns product responsibilities that do not belong to order processing:

- `orders_product` documents stored in `${dbLoginPrefix}-orders`.
- Product normalization and public mapping.
- Product CRUD APIs under `/api/orders/products`.
- Storefront APIs under `/api/store/products`.
- Product stock and immediate stock decrement during cash-on-delivery checkout.
- The `/admin/orders/products` editing page.
- Product-related CouchDB views in `_design/orders`.

Six apps currently extend this layer: `bitvocation`, `forest-cabin`, `kangu`, `kids-store`, `nuxt-app-starter`, and `tulin-delivery`.

### 2.2 Indux product form model

Indux separates three useful concepts:

1. Base field definitions containing a name, primitive type, allowed values, default value, and array flag.
2. Product types containing ordered field assignments, including product-versus-SKU placement and table-list visibility.
3. Product and SKU documents containing dynamically keyed values rendered from the selected product type.

Indux also provides:

- A special `Base` product type whose fields are inherited by other types.
- Dynamic product and SKU forms.
- Field renderer selection.
- Product type and base-field editors.
- Hierarchical storefront categories.
- Product lists and imports that derive behavior from the product type definitions.

The design must retain the schema-driven flexibility while addressing the following weaknesses:

- Field and type relationships depend on mutable names rather than stable IDs.
- `$baseFields`, `$productTypes`, and `$categories` are aggregate documents that create broad revision-conflict domains.
- Product type editing, rendering, list behavior, filtering, imports, and validation are coupled through a large store.
- Form structure is a flat ordered list without explicit visual categories or sections.
- Schema changes take effect without a draft, preview, or immutable publication step.
- Dynamic values are loosely typed and invalid or removed values have no explicit lifecycle.

## 3. Goals

- Establish `products` as the sole owner of product and SKU catalog data.
- Support schema-driven product and SKU forms.
- Support two-level visual form layout: categories contain sections; sections contain ordered fields.
- Support reusable form fragments and product-type-specific additions.
- Support simple and variant products through one normalized SKU contract.
- Integrate all administrative editing through `admin_workspace`.
- Provide a draft, preview, validate, and publish workflow for form schemas.
- Use stable IDs for definitions and references.
- Own hierarchical storefront categories independently from form categories.
- Own basic SKU stock balances and idempotent reservation operations.
- Preserve existing consumers through migration tooling and temporary API adapters.
- Follow the per-app CouchDB and `_config` conventions of this repository.

## 4. Non-goals for the first release

- Full Indux inventory accounting, supplier management, purchase costs, stock-event history, or warehouse operations.
- Order, payment, shipping, fulfillment, or invoice management.
- Arbitrarily nested form-layout groups.
- App-provided arbitrary Vue components stored or executed from CouchDB.
- Automatic destructive cleanup of values belonging to removed schema fields.
- Automatic inference of multiple product types from legacy documents.
- Immediate removal of legacy API routes.

## 5. Ownership and dependencies

### 5.1 Products layer responsibilities

The new layer owns:

- Field definitions and renderer metadata.
- Reusable form fragments.
- Product types, schema drafts, and published schema versions.
- Form categories and sections.
- Storefront product categories.
- Products and SKUs.
- Stable price and currency data.
- Basic stock balances and reservations.
- Public product read APIs.
- Protected catalog, schema, category, inventory, and migration APIs.
- Admin workspace pages and components.
- Legacy product migration and compatibility mapping.

### 5.2 Orders layer responsibilities

The orders layer retains:

- Checkout orchestration.
- Orders and immutable order-line snapshots.
- Payment, fulfillment, delivery, and order status.
- Calls to the products-layer reservation service.
- Temporary legacy HTTP adapters during the transition.

The orders layer must not read, write, or index product documents directly after migration.

### 5.3 Layer composition

- `products` extends `../database` and exports the alias `#products`.
- Consuming apps also extend `auth` and `admin_workspace` to use the bundled administrative UI.
- Server authorization relies on the existing authenticated-session contract and enforces product-specific capabilities.
- Image fields support URL values in core. ImageKit upload integration is enabled through the existing ImageKit layer when it is present; product persistence never depends on an ImageKit-only document shape.
- Environment configuration follows CouchDB `_config` sections named `cf_env_<app-slug>` when applicable.

## 6. Database and document model

The layer uses a per-app CouchDB database named `${dbLoginPrefix}-products`.

### 6.1 Field definition

Document ID: `product_field_definition:<id>`  
Document type: `product_field_definition`

Contains:

- Stable `id` and immutable machine `key`.
- Editable label, description, and help text.
- Renderer type and normalized value type.
- Cardinality and options.
- Default value.
- Validation rules.
- Supported placement scopes: product, SKU, or both.
- Public/private exposure metadata.
- Lifecycle status and timestamps.

The bundled renderer registry includes text, textarea/rich text, number, boolean, select, multiselect, money, image, and SKU renderers. Consuming apps may register additional trusted renderer implementations through a Nuxt extension hook. CouchDB definitions reference registered renderer IDs; they do not contain executable component code.

### 6.2 Reusable form fragment

Document ID: `product_form_fragment:<id>`  
Document type: `product_form_fragment`

Contains:

- Stable identity and display metadata.
- Editable draft layout.
- Form categories, sections, and ordered field placements.
- Placement-specific presentation metadata such as width, required state, help text, and visibility.
- Revision and timestamps.

Fragments may be composed by many product types. Recursive fragment composition is not allowed.

### 6.3 Product type

Document ID: `product_type:<id>`  
Document type: `product_type`

Contains:

- Stable identity, name, slug, and status.
- Commerce mode: `simple` or `variant`.
- Ordered reusable-fragment references.
- Type-specific category, section, and field placements.
- Draft revision metadata.
- Current published schema version.
- Timestamps and audit metadata.

Product types may combine reusable fragments with their own layout and fields. Duplicate effective field placements are publication errors unless a future explicit override contract is introduced.

### 6.4 Published schema version

Document ID: `product_schema_version:<type-id>:<version>`  
Document type: `product_schema_version`

Contains an immutable, completely resolved snapshot of:

- Product type identity and commerce mode.
- Fragment and local layout content.
- Field definition snapshots.
- Product/SKU placement.
- Validation and presentation metadata.
- Publication author, timestamp, and source revisions.

Embedding the resolved definitions prevents later fragment or field edits from changing a published schema silently.

### 6.5 Storefront category

Document ID: `product_category:<id>`  
Document type: `product_category`

Contains:

- Stable identity, name, slug, description, image, and visibility.
- `parentId` rather than nested child documents.
- Sort order and timestamps.

Storefront categories are independent from form-layout categories.

### 6.6 Product

Document ID: `product:<id>`  
Document type: `product`

Stable system fields include:

- Product type ID.
- Last validated schema version.
- Name, slug, status, and storefront category IDs.
- Commerce mode copied from the active type for query safety.
- Dynamic product-level `values`, keyed by stable field-definition ID.
- Legacy aliases and migration metadata where applicable.
- Created and updated timestamps.

Unknown or removed field values remain recoverable until an explicit cleanup migration.

### 6.7 SKU

Document ID: `product_sku:<id>`  
Document type: `product_sku`

Stable system fields include:

- Parent product ID.
- SKU code, name, status, price, and currency.
- `isDefault` for the automatically managed SKU of a simple product.
- Dynamic SKU-level `values`, keyed by stable field-definition ID.
- Legacy aliases and timestamps.

### 6.8 Inventory and reservations

Inventory document ID: `product_inventory:<sku-id>`  
Reservation document ID: `product_stock_reservation:<id>`

Inventory stores available and reserved quantities with CouchDB revision metadata. Reservations store an idempotency key, SKU quantities, state, expiry, and related order reference.

### 6.9 Migration job

Document ID: `product_migration:<id>`  
Document type: `product_migration`

Contains source database information, app slug, mappings, dry-run results, progress cursor, counts, warnings, errors, generated IDs, execution state, and timestamps. Jobs are resumable and idempotent.

## 7. Product commerce modes

### 7.1 Variant products

A variant product is a parent product containing one or more explicitly managed SKUs. Product-level fields render in the main form, and SKU-level fields render in the SKU editor/table. Each SKU owns price, currency, status, stock, and its dynamic SKU values.

### 7.2 Simple products

A simple product presents one unified admin form and no separate variant-management step. Internally, it always owns exactly one automatically managed default SKU. SKU-level fields appear inline in the product form but persist on that default SKU document.

Public APIs expose a normalized `skus` array for both modes and a `defaultSku` convenience object for simple products.

### 7.3 Mode conversion

- Simple to variant preserves the default SKU as the first visible SKU.
- Variant to simple is blocked unless each affected product has one SKU or an administrator supplies an explicit merge strategy.
- Publishing a commerce-mode change for a populated type requires a migration plan; it cannot take effect as an ordinary schema-only publication.

## 8. Form composition and publication

### 8.1 Layout rules

- Form categories contain sections.
- Sections contain ordered field placements.
- Categories and sections use stable IDs.
- Fields may be reordered within or across sections.
- Product and SKU placement must be supported by the referenced field definition.
- A field may appear only once in the effective product-type layout.
- Form categories never imply storefront category assignment.

### 8.2 Draft and preview

Administrators edit drafts without changing the active product editor. Draft preview resolves all fragments and local layout against representative product and SKU data.

### 8.3 Publication

Publishing performs the following server-side steps:

1. Validate references, values, defaults, renderer availability, field placement, duplicate placement, layout structure, fragment composition, and commerce-mode safety.
2. Resolve fragment and local layout content into one complete snapshot.
3. Write an immutable schema-version document.
4. Update the product type's published-version pointer using its current CouchDB revision.

If the pointer update conflicts, the unreferenced immutable snapshot remains harmless and recoverable.

### 8.4 Product behavior after publication

Editors render the latest published schema. Existing values are preserved. New defaults are proposed when a product is edited or explicitly migrated; they are not written silently across the catalog. The product records the schema version against which it was last successfully validated.

## 9. Admin workspace integration

The layer contributes a role-aware `Products` section through `appConfig.adminWorkspace.sections`. All pages use the `admin-workspace` layout and the repository's auth middleware contracts.

Routes:

- `/admin/products` — paginated, searchable product and SKU catalog.
- `/admin/products/new` — new product editor.
- `/admin/products/:id` — existing product editor.
- `/admin/products/types` — product types, draft state, and published versions.
- `/admin/products/fragments` — reusable form fragments.
- `/admin/products/fields` — reusable field definitions and renderer types.
- `/admin/products/categories` — hierarchical storefront categories.
- `/admin/products/migrations` — legacy migration discovery and execution.

### 9.1 Form builder

The builder supports:

- Drag-and-drop categories, sections, and fields.
- Reordering within and across sections.
- Fragment composition and type-specific layout.
- Field defaults, validation, required state, help text, width, and visibility.
- Product-versus-SKU placement.
- Draft preview.
- Validation results and a diff from the current published version.
- Explicit publication.

### 9.2 Product editor

The editor:

- Resolves the selected type's published schema.
- Renders form categories and sections.
- Displays field and section validation state.
- Separates storefront category assignment from form organization.
- Renders simple-product SKU fields inline.
- Renders a SKU table and SKU editor for variant products.
- Preserves values for inactive or removed fields without exposing them as ordinary editable fields.

The implementation is native Vue/Nuxt and does not port Quasar-specific components from Indux.

## 10. Permissions

Server routes enforce capabilities rather than a single broad admin check:

- Product catalog view.
- Product catalog edit.
- SKU and inventory edit.
- Schema draft edit.
- Schema publish.
- Storefront category manage.
- Migration administer.

Capabilities map to configurable roles in the consuming app. The default mapping grants all capabilities to `admin`. Hiding navigation is not authorization; every protected server route checks the required capability.

## 11. APIs and server services

### 11.1 Public canonical routes

- `GET /api/products`
- `GET /api/products/:slug`
- `GET /api/products/categories`
- `GET /api/products/categories/:slug`

Public responses include only published products and SKUs and only dynamic fields marked public. List routes are paginated.

### 11.2 Protected canonical routes

Protected routes are grouped under `/api/admin/products/**` and cover:

- Products and SKUs.
- Product types and schema drafts.
- Schema validation, preview, diff, and publication.
- Field definitions.
- Reusable form fragments.
- Storefront categories.
- Inventory and reservations where administrative access is appropriate.
- Migration discovery, dry run, execution, retry, and reporting.

### 11.3 Internal services

The `#products` server service surface provides typed operations for:

- Product/SKU lookup.
- Public mapping.
- Dynamic-value validation.
- Schema resolution and publication.
- Stock reservation, commit, release, and expiry reconciliation.
- Legacy mapping.

Orders consumes these services and stores immutable product/SKU/price snapshots on order lines.

### 11.4 Compatibility routes

Temporary adapters preserve:

- `/api/store/products/**`
- `/api/orders/products/**`

Adapters delegate to products-layer services, return the legacy shape, and include deprecation metadata. They contain no persistence logic.

## 12. Stock transaction flow

Checkout uses an idempotent reservation workflow:

1. Orders requests a reservation using a stable idempotency key.
2. Products validates active SKUs and quantities.
3. Inventory documents are updated with CouchDB revision checks and bounded conflict retries.
4. A reservation document records the held quantities and expiry.
5. Orders writes the order and its historical line snapshots.
6. Orders commits the reservation.
7. Failure releases it; expired pending reservations are recoverable through reconciliation.

Stable error codes distinguish unavailable stock, revision contention, duplicate requests, expired reservations, and invalid SKUs.

## 13. Legacy migration

Migration is app-specific:

1. Inspect `${dbLoginPrefix}-orders` for `orders_product` documents.
2. Generate one app-specific product type named from the consuming app slug.
3. Configure that type as `simple`.
4. Generate an app-specific reusable fragment containing the legacy form layout.
5. Map legacy fields to stable system fields or dynamic definitions.
6. Create one product and one hidden default SKU per legacy record.
7. Preserve legacy IDs and slugs through alias metadata.
8. Verify counts, values, status, stock totals, slugs, and public response parity.
9. Enable compatibility routing after validation succeeds.

The admin migration workflow provides discovery, mapping review, dry run, execution progress, warnings, retry, and a final report. Rerunning a migration updates or skips records generated by that job rather than creating duplicates.

## 14. Error handling and concurrency

- CouchDB `_rev` values provide optimistic concurrency.
- Conflict responses include the affected entity and a stable `SCHEMA_CONFLICT` or `DOCUMENT_CONFLICT` code.
- Publishing never overwrites a newer draft revision.
- Unknown dynamic values are preserved and reported.
- Invalid inputs return field-addressable validation issues.
- Migration failures retain their cursor and per-document result.
- Public errors do not expose database names, credentials, revisions, or private field content.
- Representative stable codes include `INVALID_FIELD_VALUE`, `INVALID_SCHEMA`, `SCHEMA_CONFLICT`, `SKU_UNAVAILABLE`, `STOCK_CONFLICT`, `RESERVATION_EXPIRED`, and `MIGRATION_MAPPING_REQUIRED`.

## 15. CouchDB views and query behavior

Design documents index:

- Products by status, type, slug, category, and updated timestamp.
- SKUs by parent product, code, status, and updated timestamp.
- Storefront categories by parent and sort order.
- Field definitions, fragments, product types, and schema versions by status and identity.
- Migration jobs by state and timestamp.
- Reservations by state and expiry.

Catalog and admin list endpoints use cursor or bounded page-based pagination. They must not load the entire product database into client memory.

## 16. Testing strategy

### 16.1 Unit tests

- Field coercion and validation.
- Defaults and visibility.
- Fragment resolution.
- Duplicate and invalid placement detection.
- Category/section layout rules.
- Renderer registry resolution.
- Simple and variant commerce modes.
- Public response mapping.
- Capability evaluation.

### 16.2 Schema tests

- Missing field or fragment references.
- Recursive composition rejection.
- Invalid defaults and value types.
- Unavailable renderers.
- Product/SKU scope mismatch.
- Unsafe commerce-mode changes.
- Publication revision conflicts.

### 16.3 Database integration tests

- Database and design-document initialization.
- Views and pagination.
- Document revision conflicts.
- Immutable schema publication.
- Idempotent reservations.
- Reservation commit/release.
- Expired-reservation reconciliation.

### 16.4 Migration tests

- Complete legacy field mapping.
- App-specific type and fragment generation.
- Archived and inactive products.
- Duplicate slugs and aliases.
- Partial failure and resume.
- Rerun idempotency.
- Product, SKU, status, value, and stock parity.

### 16.5 Component and browser tests

- Built-in field renderers.
- Builder drag-and-drop state.
- Form categories and sections.
- Fragment composition.
- Draft preview and publication errors.
- Simple-product unified editing.
- Variant SKU editing.
- Storefront category management.
- Authenticated `admin_workspace` navigation and capability enforcement in a representative consumer app.

### 16.6 Contract tests

- Canonical public/admin API responses.
- Legacy adapter responses.
- Products-to-orders reservation contract.
- Private dynamic-field exclusion.

## 17. Observability and recovery

Structured logs include operation IDs, schema versions, migration IDs, reservation IDs, and safe error codes. Publishing, migration, and stock operations expose enough state for retry without direct database editing.

Migration reports are persisted in the layer's `docs/implementation_results` convention when development tasks complete. Runtime migration state remains in CouchDB migration documents.

## 18. Rollout sequence

1. Scaffold the products layer, alias, database initialization, document types, and validation foundation.
2. Implement field definitions, fragments, product types, layouts, and schema publication.
3. Implement product/SKU persistence and simple/variant editing.
4. Implement storefront categories.
5. Implement inventory and reservation services.
6. Implement canonical public and protected APIs.
7. Integrate all admin pages into `admin_workspace`.
8. Implement migration discovery, dry run, execution, and verification.
9. Convert the orders layer to the typed products service and compatibility adapters.
10. Validate one representative consumer, then migrate the remaining five consumers individually.
11. Track legacy-route use and remove adapters only in a later explicit release.

## 19. Acceptance criteria

- A consuming Nuxt app can obtain the complete products admin workspace by extending the required layers.
- Administrators can build, preview, validate, and publish product forms organized into categories and sections.
- Product types can compose reusable fragments and add type-specific layout.
- Trusted consuming apps can register additional field renderers.
- Simple products edit as one form while persisting one default SKU.
- Variant products support multiple explicitly managed SKUs.
- Products and SKUs validate against immutable published schemas.
- Storefront categories remain independent from form layout.
- Public APIs return only active/published, public-safe data.
- Orders reserve product stock through a typed products-layer contract.
- Each current consumer can dry-run and execute an idempotent migration into its own app-specific product type.
- Existing public and admin product consumers continue working through temporary compatibility adapters.
- Unit, integration, component, browser, migration, and contract tests cover the critical paths described above.

