# Public shop API contract — v1

Status: proposed contract, with TypeScript interfaces in `utils/shop-api.ts`. No public
routes, payment processing, or deployment controls are implemented by this change.
Scope: guest shopping, simple/variable products, one store currency, provider-hosted
payment. Customer accounts, coupons, reviews, uploads, order edits and refunds are outside v1.

## Exposure boundary

Public host exposes only the allowlisted shop routes below and the selected payment
provider webhook. Admin host runs behind Cloudflare Tunnel plus an identity access
policy; retain application admin-role checks. Tunnel transport alone is not authorization.
Public ingress AND the public application must reject `/admin/**`, `/api/admin/**`,
ImageKit upload endpoints, database proxies and every other inherited privileged route.
Prefer separate public/admin builds. Do not rely on hiding navigation or DNS separation.
CouchDB and internal mutation services are not directly internet-accessible.

## HTTP interface

Base: `/api/shop/v1`. JSON only; unknown request fields are rejected.

| Method and path | Input | Output | Access/cache |
| --- | --- | --- | --- |
| GET `/products` | cursor, limit, search, category (slug), sort | ShopPage<ShopProductSummary> | Anonymous; short public cache |
| GET `/products/:slug` | slug | { product: ShopProduct } | Anonymous; short public cache |
| GET `/categories` | cursor, limit | ShopPage<ShopCategory> | Anonymous; short public cache |
| POST `/quotes` | ShopQuoteInput | { quote: ShopQuote } | Guest session; no-store |
| POST `/checkouts` | ShopCheckoutInput; Idempotency-Key header | { checkout: ShopCheckout } | Owning guest session; no-store |
| GET `/checkouts/:checkoutId` | opaque checkout ID | { checkout: ShopCheckout } | Owning guest session; no-store |

Successful reads and quotes return 200; a newly created checkout returns 201.
Idempotent checkout replay returns the recorded response, including its status.
Errors use ShopApiError: 400 malformed request, 404 missing/inaccessible resource,
409 stale quote/stock/idempotency conflict, 422 field validation, 429 throttling
(with Retry-After), 503 temporary inability to complete safely. Never return DB errors.

The independent payments layer owns provider-only POST
`/api/payments/v1/webhooks/netopia`, separate from these six shop operations. Additional
provider callbacks require explicit registration. No callback is exposed under the shop prefix.
Verify the raw body signature and timestamp, deduplicate event IDs, and verify expected
merchant, payment identity, currency and amount. A browser redirect never marks an order paid.

## Catalog projection

Explicitly construct public DTOs; never spread a ProductDocument or OrderDocument.
Only published products and enabled variations are visible. Missing, draft and trashed
products all return the same 404. Only visible attributes and variation choices needed
for purchase are returned. Category lists expose only categories needed for the published
catalog (including their ancestors), without private counts.

Omit revisions, CouchDB IDs, exact inventory, stock-management flags, custom fields,
internal notes and customer records. Public product/variation IDs identify items, not
permissions. Sanitize editor HTML with an allowlist and restrict media URLs to HTTPS
on configured media hosts. No server-side fetching of shopper-supplied URLs.

Return current effective prices in integer minor units with an explicit currency.
Unavailable/unpriced variants cannot be purchased. Price ranges cover purchasable
variants. Reject backorders in v1 until a deliberate backorder policy exists.
Catalog cache freshness is never proof of price or stock at checkout.

## Guest session and checkout lifecycle

The first same-origin quote request may establish a random opaque guest-session cookie:
Secure, HttpOnly, SameSite=Lax, Path=/, host-only (prefer a __Host- name).
Validate Origin on POST, require application/json, and disallow cross-origin credentialed
access. Do not accept admin cookies as checkout ownership. All private responses,
including errors, use Cache-Control: no-store and bypass CDN caching.

1. Browser owns its cart. Quotes accept only product/variation IDs, quantities and delivery
   destination. Server loads published catalog data and computes prices, shipping and tax.
   Quote creation performs no stock mutation and creates no order.
2. Persist a session-bound quote for 10 minutes. It binds normalized lines, destination,
   shipping method, currency and totals. Taxes/shipping must be configured server-side;
   unsupported destinations fail validation rather than silently becoming free shipping.
3. Checkout resolves that quote, validates addresses against the quoted destination and
   rechecks publication, variants, prices and stock. Changed totals require a new quote
   and customer acceptance; never silently charge a different amount.
4. Atomically claim the Idempotency-Key scoped to the guest session and normalized payload.
   Concurrent equal requests share one result; differing payloads return 409. Retain records
   at least 24 hours. Consuming a quote can create only one checkout, even with new keys.
5. Reserve stock before opening payment using the existing on-hold stock-holding state.
   Record the immutable purchase generation and initiate payment through the independent
   payments service with server-owned return URLs. Mark overdue attempts for review; a local
   deadline does not prove a remote session can no longer charge. Provider outages must leave
   recoverable state, not a second order.
6. A durable verified payment event lets products move on-hold to processing without reducing
   stock twice. Release reserved stock only after confirmed final failure/cancellation or an
   audited reconciliation; NETOPIA cancellation/status support cannot yet be assumed. Serialize
   event processing and admin mutations per order. Late payment after release
   requires reconciliation/refund; never fulfill without stock or silently drop the payment.
7. Checkout reads require both the opaque ID and matching guest session. Return 404 for
   another session and no address/email/private notes. No public order-list or number lookup.

The existing admin save path accepts editable prices and statuses. Never pass shopper JSON
straight to it. Build a trusted command from verified server state. Stock mutations must
still use planStockChanges → saveOrderFromBody; harden that shared workflow before launch.

## Bounds and abuse controls

Starting contract limits: 64 KiB JSON bodies; 50 distinct cart lines; quantity 1–99 per line;
limit 1–50 (default 20); search 100 characters; opaque cursors at most 512 characters;
IDs/slugs at most 120 characters. Reject duplicate product/variation lines and unsafe
numeric values. Address fields max 200 characters, email 254, phone 40, note 2000.
Apply database pagination before materializing records; public routes must not reuse the
current full-catalog/full-orders scans. Bound variant response size before publication.

Rate-limit at edge and origin by IP plus guest session, with stricter checkout quotas and
limits on active unpaid reservations. Tune thresholds from traffic; do not trust forwarded
IP headers except from the configured ingress. Challenge suspicious checkout attempts
before reserving stock. Log request IDs, decisions and internal references, not bodies,
cookies, addresses or payment URLs. Alert on reservation churn and reconciliation failures.

## Implementation gates

- Public deployment tests prove inherited admin/upload/database routes are unreachable,
  including direct-origin access and forged Host/forwarded headers.
- Explicit DTO tests prove draft data, disabled variants, private fields and unsafe HTML
  cannot escape. Test ownership failures and private-response cache headers.
- Add bounded runtime schemas; TypeScript interfaces alone validate nothing on the wire.
- Confirm forged prices/status/stockReduced, expired quotes, replay and parallel submissions
  cannot alter authoritative values or duplicate orders/payment sessions.
- Current stock updates span documents with best-effort rollback. Add durable recovery and
  concurrency control shared by admin and checkout before enabling public payment. Exercise
  process crashes, partial writes, webhook retries and expiry/payment races.
- Define durable quote, session, idempotency and payment-event storage before handlers.
  Do not add CouchDB document kinds casually: record the reason in a separate design decision.
- Choose the payment provider, tax/shipping rules and operational recovery policy before launch.
  Until these gates pass, keep checkout disabled. Catalog endpoints can ship independently.

## Future course sales

See the [revised payments and fulfillment design](superpowers/specs/2026-11-14-products-payments-design.md).
Payments is independent; products owns commerce; courses owns content, enrollment and access.
Course access is a fulfillment kind, not a replacement for simple/variable product types.
The current TypeScript contract remains physical/guest-checkout oriented. Before course sales,
extend it and its runtime schemas for authenticated purchaser and authorized attendee identity, dated course-offering projection,
course-only carts without shipping, and mixed-cart fulfillment. Do not infer enrollment from
a guest email or a payment redirect. These additions are planned, not implemented.
