# Payments layer

Provider-neutral server-only payment attempts and durable financial events. First adapter:
NETOPIA API v2 hosted card checkout, sandbox only. No card-entry fields, client prices, public
start endpoint, fake-paid endpoint, or imports of products/courses.

Consumers extend payments and database, then call `createPaymentsService` using trusted immutable
purchase data. Register a durable consumer with `registerPaymentsConsumer`; dispatch through
`deliverPaymentsEvents`. Consumer errors leave the indexed outbox pending. Starting is separate
from fulfillment. The consumer must authorize, price and reserve its purchase before starting.

The paleologu-com app wires products checkouts to course group fulfillment and runs the retry
worker. See `../../apps/paleologu-com/docs/netopia-sandbox.md` for setup, routes and limitations.

Run from this directory:

```sh
PAYMENTS_COUCHDB_TEST=1 bunx vitest run --config vitest.config.ts
```

Requires local CouchDB bootstrap credentials for the isolated persistence test. All provider
network calls are simulated; no real payments or email. Production sandbox acceptance is pending
merchant credentials and an HTTPS callback origin. Do not enable production using this adapter.
