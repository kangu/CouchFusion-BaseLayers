# Orders integration with the products layer

Date: 2026-07-19

## Outcome

The orders layer no longer owns product documents, CouchDB product views, stock mutation, or the product editing interface. It extends the products layer and consumes its typed catalog and inventory services through `server/utils/products-client.ts`.

## Compatibility boundary

- `/api/store/products/**` and `/api/orders/products/**` remain available as deprecated adapters.
- Responses retain the former flat `orders_product` and public storefront shapes and include replacement endpoint metadata.
- The adapter maps product dynamic values, the default SKU price, and SKU inventory back to legacy fields.
- Legacy writes require `runtimeConfig.orders.productsTypeId` to identify a published simple product type. New integrations should write through `/api/admin/products` instead.
- `/admin/orders/products` redirects to the products layer editor at `/admin/products`.

## Checkout and inventory

Cash-on-delivery checkout now:

1. Resolves active products and default SKU IDs through the products service.
2. Builds an immutable purchase snapshot in the former order response shape.
3. Reserves SKU stock with the purchase ID as the idempotency key.
4. Writes only the purchase document to `<dbLoginPrefix>-orders`.
5. Commits the reservation after persistence, or releases it when persistence fails.

Callers may provide `Idempotency-Key`. The resulting order ID is deterministic, and the persisted order records both the key and inventory reservation ID. A retry returns the same order and resumes an interrupted reservation commit instead of creating another purchase.

The orders design document now contains purchase-only views. Existing flat products are retained in old databases for migration/audit purposes but are no longer read or updated by orders runtime paths.

## Repository boundary

No consuming application repository was modified. Each application repository should independently update its layers dependency, configure its product type/capabilities, migrate its legacy catalog, validate `/admin/products`, and then move callers from compatibility routes to canonical products APIs.

## Verification

- `bunx vitest --config vitest.config.ts products/tests orders/tests` — 28 files, 79 tests passed.
- The isolated Nuxt consumer fixture was switched through the orders layer and built successfully (client, SSR, and Nitro), including both canonical products routes and legacy orders compatibility routes.
