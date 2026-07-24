# Consumer repository adoption checklist

Apply this checklist independently in each consuming app repository. Do not
batch-write or batch-commit across consumers.

- [ ] Create an app-specific feature branch.
- [ ] Update the layers dependency/reference to the verified `products-layer`
      revision.
- [ ] Compose `admin_workspace`, `auth`, and `orders`, or add Products directly
      when orders is not used.
- [ ] Set `dbLoginPrefix` and configure `runtimeConfig.products.roleMap`.
- [ ] Set `runtimeConfig.orders.productsTypeId` only while legacy write
      compatibility remains enabled.
- [ ] Reset or recreate old Products-layer data; do not reuse standalone
      Fields, Form Fragments, old-shape Product Types, Products, or SKUs.
- [ ] Build the consuming app before creating production data.
- [ ] Authenticate through `POST /api/login-with-password` in the same browser
      context used for admin QA.
- [ ] Verify the Products sidebar contains Catalog, Product types, Categories,
      and Migrations only.
- [ ] Verify `/admin/products`, `/new`, `/:id`, `/types`, `/types/new`,
      `/types/:id/edit`, `/categories`, and `/migrations`.
- [ ] Confirm `products:types:manage` grants Product Type composition and that
      no forms-only role/capability is configured.
- [ ] Add an unsaved Product Type with sections and representative Product- and
      SKU-scoped core fields.
- [ ] Confirm the Product Types index stays read-only and New/Edit open
      dedicated full-width pages.
- [ ] Confirm label-to-key behavior, Select/Multi-select options, SKU scope,
      field movement/removal, and Add/Save/Cancel actions.
- [ ] Confirm deleting a referenced type and changing a populated type's
      commerce mode are blocked.
- [ ] Keep the canonical Product/inventory editor administrator-only. Custom
      stock surfaces also require catalog-view permission and consumer-owned
      navigation authorization.
- [ ] If required, run legacy discovery and dry run against the orders
      database.
- [ ] Confirm migration generates one embedded Product Type and no standalone
      form documents.
- [ ] Verify migrated counts, slugs/aliases, states, content, prices, default
      SKUs, inventory, and public-response parity.
- [ ] Place and retry a test order with one stable `Idempotency-Key`; confirm
      stock is not consumed twice.
- [ ] Move callers to canonical `/api/products` and `/api/admin/products`
      routes and record remaining compatibility callers.
- [ ] Run the consumer's tests and production build.
- [ ] Save the result in that repository's `docs/implementation_results`
      folder and commit only that repository.
