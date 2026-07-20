# Schema-driven products layer complete

Date: 2026-07-19

## Delivered

- Dedicated `${dbLoginPrefix}-products` persistence and CouchDB design document.
- Typed reusable fields, trusted renderer registry, mutable product types, and visual form categories/sections. Product types now embed their current resolved contract and are immediately usable when saved.
- Simple products with an embedded managed default SKU and variant products with explicit SKU management.
- Canonical admin and storefront APIs, storefront category trees, and a complete `admin_workspace` editing surface.
- Conflict-aware SKU inventory, idempotent reservations, commit/release transitions, and expired-reservation reconciliation.
- App-specific legacy orders discovery, dry run, deterministic mapping, checkpointed execution, parity reporting, and retry.
- Orders-layer extraction: purchase-only orders persistence, products service adapter, deprecated legacy HTTP shapes, SKU snapshots, and reserved-stock checkout.
- Isolated Nuxt consumer fixture composing admin workspace, auth, orders, products, and database layers.
- Explicit per-repository rollout checklist for all six known consumers without modifying their repositories.

## Verification evidence

- Consumer-build contract: 3 tests passed, including a real production build.
- Products and orders suites: 28 files and 79 tests passed after reviewer-driven hardening.
- Consumer fixture: Nuxt client, SSR, and Nitro production build completed successfully, including canonical products and legacy compatibility routes.
- Scoped Nuxt type-check reported no diagnostics in the products layer or changed orders/database integration files. The composed check remains nonzero on pre-existing diagnostics in inherited admin, auth, database, and orders sources outside this change.
- `git diff --check` completed without whitespace errors.

The fixture build requires non-production values for `COUCHDB_ADMIN_AUTH` and `COUCHDB_COOKIE_SECRET` because the composed auth layer validates both during Nuxt initialization.

## Review hardening

The completion review identified and drove fixes for migration/view coupling, stale checkpoint revisions, partial CouchDB bulk failures, persisted migration parity, legacy alias lookup, stable checkout idempotency, restartable released reservations, resumable per-reservation inventory transitions, placement-scoped validation, commerce-mode safety, stable-field runtime validation, SKU dynamic field editing, and full form/type/fragment/field/category editing controls.
