# Idempotent inventory reservations

## Scope

Provide revision-safe stock management for both simple and variant product
SKUs, with checkout reservation semantics that can be consumed by orders.

## Implementation summary

- Added deterministic SHA-256 reservation IDs derived from idempotency keys.
- Normalized duplicate request items and sorted SKU updates to reduce conflict
  risk.
- Added three-attempt optimistic revision retries for inventory mutations.
- Added compensating writes when a later SKU in a multi-SKU operation fails.
- Added pending → committed, released, and expired transitions with idempotent
  replay and state-conflict rejection.
- Added per-reservation inventory allocation ledgers plus transition claims and
  per-SKU checkpoints, allowing commit/release to resume after a failed write
  without applying an inventory mutation twice.
- Persisted an `allocating` reservation before inventory mutation, with
  per-SKU allocation checkpoints so interrupted allocation can resume safely.
- Allowed a released or expired, unassociated reservation to restart with the
  same idempotency key, making checkout retries safe after transient order
  persistence failures.
- Associated reservations with order IDs before order persistence and excluded
  associated reservations from expiry reconciliation.
- Added expiry reconciliation through the CouchDB reservation state/expiry view.
- Added protected admin endpoints for setting available stock and reconciling
  expired reservations.

## Stock semantics

- Reserve: `available -= quantity`, `reserved += quantity`.
- Commit: `reserved -= quantity`; available stock is already consumed.
- Release or expiry: `available += quantity`, `reserved -= quantity`.

## Verification

```bash
bunx vitest --config vitest.config.ts \
  products/tests/inventory-service.spec.ts \
  products/tests/inventory-routes.spec.ts
```

Result: reservation behavior and protected route imports passed.
