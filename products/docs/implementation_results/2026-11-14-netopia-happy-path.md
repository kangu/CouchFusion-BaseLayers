# NETOPIA hosted checkout happy path

Implemented independent payments layer with sandbox adapter and private CAS payment storage;
immutable server-priced products course checkouts; app checkout/quote/status routes, authenticated
billing UI and return page; atomic group reservation/confirmation with self/gift/guest metadata;
verified raw-body RS512 notification handling and durable indexed fulfillment retry.

Defaults remain disabled. No credentials, real transactions, emails, public tunnel, accounts,
prices or course editions were created. Existing app/course data remains unchanged. The only
new database initialization at runtime creates/protects payment storage and installs its index;
products storage gets a separate payments index without replacing its existing product indexes.

Tests: 11 payments tests (including actual isolated CouchDB), 80 course tests (including UI paid
booking and actual CouchDB), 25 existing product/order tests and 3 app startup tests (119 total). Production build succeeds. Dev server restarted on port 4130. HTTP checks: catalog 200, private checkout read/start 401 without a session, admin readiness 404 without admin auth, unconfigured webhook 503. Browser review was
not performed in this task. Merchant sandbox acceptance is still pending.

See app docs/netopia-sandbox.md for exact configuration keys, secure-file setup, URLs, product
binding and test steps. Later work: operational reconciliation/refunds/cancellations/hold expiry,
checkout admin ledger, broader currencies/billing countries, additional provider adapters and
public account registration. Live environment is rejected, not silently routed to sandbox.
