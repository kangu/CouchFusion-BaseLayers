# Consumer repository adoption checklist

Apply this checklist independently in each consuming application repository: `bitvocation`, `forest-cabin`, `kangu`, `kids-store`, `nuxt-app-starter`, and `tulin-delivery`.

Do not batch-write, batch-commit, or coordinate unreviewed changes across these repositories. Complete, verify, document, and commit one repository at a time so app-specific product types, auth roles, data, and storefront behavior remain isolated.

For each repository:

- [ ] Create an app-specific feature branch.
- [ ] Update the checked-out layers dependency/reference to the verified `products-layer` revision.
- [ ] Compose `admin_workspace`, `auth`, and `orders` (which includes `products` transitively), or add `products` directly before any consumer that imports `#products`.
- [ ] Set `dbLoginPrefix`; configure `runtimeConfig.products.roleMap` and trusted `rendererIds`. Set `runtimeConfig.orders.productsTypeId` only for legacy write compatibility.
- [ ] Build the application before touching production data.
- [ ] Start the app and authenticate with `POST /api/login-with-password` in the same cookie-preserving browser context.
- [ ] Verify Products navigation and `/admin/products`, `/new`, `/:id`, `/types`, `/fragments`, `/fields`, `/categories`, and `/migrations`.
- [ ] Verify the author flow: **Fields → Fragments → New type → Add type → New product**; confirm the slug follows the name until manually edited and the saved type is immediately selectable.
- [ ] Confirm the fixed `products:forms:manage` roles (`admin`, `product-forms-manager`) and configure the intended `products:types:manage` roles.
- [ ] Keep the embedded `/admin/products/:id` stock editor administrator-only. If adding a custom non-admin stock surface, grant both `products:inventory:edit` and `products:catalog:view`, and provide matching consumer page/navigation authorization.
- [ ] Confirm deleting a referenced type and changing a populated type's commerce mode are blocked.
- [ ] Run migration discovery and dry run against that app's legacy orders database.
- [ ] Review the generated app-specific simple product type, visual form categories/sections, field definitions, and legacy fragment.
- [ ] Execute the migration only after source signature/count review.
- [ ] Verify product count, unique slugs/aliases, status, descriptions/tags/images, prices, default SKUs, inventory, and public response parity.
- [ ] Place a test cash-on-delivery order with a stable `Idempotency-Key` header and retry it; confirm stock is not double-consumed and the order snapshot contains product/SKU identity plus the reservation reference.
- [ ] Move storefront/admin callers to canonical `/api/products` and `/api/admin/products` routes where practical; record any remaining compatibility callers.
- [ ] Save the result in that repository's app/layer `docs/implementation_results` folder.
- [ ] Run that repository's tests and production build, review its diff, and commit only that repository.
