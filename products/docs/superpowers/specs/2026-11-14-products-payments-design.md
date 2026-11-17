# Independent payments, product commerce and future course fulfillment

Status: revised design for implementation planning. No payment or course implementation,
new routes, migrations or live transactions are introduced by this document.

## Intent and chosen approach

Use three separate layers with one purchasing flow:

- **payments** owns provider communication, payment attempts, financial state, notifications,
  refunds where supported, and durable delivery of financial events. NETOPIA hosted checkout
  is the first adapter. Payments must run without products or courses installed.
- **products** owns catalog, prices, taxes/shipping, checkout, orders, physical stock and
  fulfillment orchestration. It calculates the amount and requests payment through an internal
  payments service. It never delegates pricing authority to a browser or payment provider.
- **courses** (future) owns lessons, materials, enrollments, access checks and learner progress.
  A product can sell access to a course; the course itself is not a product document.

Dependencies: products optionally consumes payments; courses and products are connected through
an explicitly registered fulfillment adapter in the consuming app. Payments imports neither.
The base products layer continues to support manual orders without payments or courses.
A course offer cannot be published/purchased without a working course fulfillment adapter.

Considered: embedding payment persistence in orders (simple initially but couples every payer
to product commerce), independent payments (selected for reuse and future course sales), and
course-specific checkout (rejected: duplicates pricing, payment and refund logic). Course sales
still go through products; the courses layer does not call payment providers directly.

Defaults: hosted card entry, one-time payments, explicit sandbox/live mode, RON/EUR with two
minor decimal places initially, one active payment attempt per immutable purchase generation.
Ambiguous remote outcomes never trigger an automatic new attempt or provider switch.

## Verified research and limitations

NETOPIA recommends JSON API v2; legacy XML v1 is being phased out.
Source: https://doc.netopia-payments.com/docs/payment-api/

The live specification lists POST /payment/card/start and a paymentURL response. Production
base is https://secure.mobilpay.ro/pay; sandbox is
https://secure.sandbox.netopia-payments.com. Its operation/status, capture, void, credit,
and expire operations still carry future-availability notices. Do not promise those
capabilities merely because their schemas exist.
Source: https://secure.sandbox.netopia-payments.com/spec

NETOPIA's own JS sample demonstrates redirecting customers to paymentURL without collecting
card data. Its PHP SDK nevertheless implements /operation/status: availability must be
verified for the merchant account. The Node documentation page also mixes v2 claims with
a legacy XML example; do not use that example as the v2 contract.
Sources:
- https://github.com/netopiapayments/sample-app-js/blob/main/app/routes/cart.js
- https://github.com/netopiapayments/composer/blob/master/src/Status.php
- https://doc.netopia-payments.com/docs/payment-sdks/nodejs/

The PHP IPN verifier uses Verification-Token, RSA JWT verification, NETOPIA Payments issuer,
POS audience and a SHA-512 digest of the request body in sub. It uses millisecond timestamps.
Implementation must pin RS512 and verify original raw bytes, not reserialized JSON. Confirm
timestamp units and acknowledgement behavior against real sandbox notifications before live.
Source: https://github.com/netopiapayments/composer/blob/master/src/IPN.php

Sandbox and live use separate API keys. POS signature and verification public key are also
required; acquire credentials through a secret channel only when performing sandbox tests.
Source: https://support.netopia-payments.com/hc/ro/articles/51918621095569

## Product and course model

Keep productType = simple | variable for pricing/variation structure. Introduce a separate
fulfillment discriminated union: { kind: physical } or { kind: course-access, courseId, offeringId }.
Existing products default to physical. For v1, fulfillment belongs to the product and is
inherited by its variations; variants can change price/options but not course/offering identity.
Use a separate sellable product per dated offering initially. Multiple products may refer to
one course/offering (e.g. price packages), sharing its seat capacity. Bundles are later extensions.

Course-access products are virtual: no shipping, dimensions or physical inventory. They do
not use stockQuantity as enrollment capacity. Courses owns an offering with delivery mode,
schedule/timezone, instructor references, optional location and seat capacity. Dated offerings
are required for Paleologu mapping, not deferred beyond course launch. Default quantity is one
seat per attendee/order line. Reject duplicate access to the same offering for the same attendee;
another edition of that course is a distinct purchase. Admin adjustments are separate commands.

Order lines snapshot fulfillment kind, courseId, offeringId, attendee reference and access policy version alongside their
commercial fields. Later product edits/deletion cannot change what an existing buyer receives.
A course referenced by a purchasable offer or unfulfilled order must be archived rather than
hard-deleted. Archive blocks new sales but does not remove purchased access or existing lessons.

Course checkout requires a verified purchaser account and an explicit attendee reference before
payment. Purchaser and learner may differ: adult self-enrollment is the default; children's
courses require an authorized guardian-managed attendee record, not a child's login or a raw
checkout email. Courses validates the purchaser-attendee relationship and eligibility. Do not
collect unnecessary child data in payments or provider metadata. Recipient claiming for gifts,
identity migration and guardian verification need a dedicated course implementation design;
child sales stay disabled until that workflow is implemented and tested.

Physical-only checkout may remain guest-based. Mixed carts require purchaser login and charge
shipping only for physical lines. Course-only checkout may still require billing information
for payment/tax, but not a physical shipping address. Subscriptions and arbitrary gift transfers
remain outside the first implementation. Payment providers receive payer billing details, not
attendee or learning-progress data.

## Scope and sequencing

Build the independent payments layer and products integration first, using admin-created
validated orders. Public catalog, guest sessions, quotes, shipping/tax policy and public checkout
handlers remain separate work: utils/shop-api.ts is still only a contract. Future checkout uses
the same internal payment bridge, never a public arbitrary-amount payment endpoint.

The course model and adapter contract are designed now; building the course editor, learning
screens, authenticated media delivery and enrollment store is a subsequent implementation.
Course-access sales remain disabled until that adapter and identity flow exist. Do not add a
fake course provider, placeholder enrollments or empty course API routes in the payment phase.

Payment v1 excludes direct card entry, saved cards, subscriptions, installments and partial
refunds. NETOPIA status/refund/void support remains capability-dependent and must be merchant-
tested. Unsupported calls return an explicit error; an audited manual provider-dashboard
resolution is distinct from a verified provider notification.

## Layer structure and interfaces

All paths below are relative to the layers repository, and describe proposed files:

- payments/nuxt.config.ts: #payments alias and private runtime configuration.
- payments/utils/payment.ts: neutral money, financial states and summaries.
- payments/server/providers/provider.ts and registry.ts: provider interface and registration.
- payments/server/providers/netopia/: HTTP transport, hosted-start mapping, notification
  verification and status mapping; no commerce/database imports.
- payments/server/utils/payments-service.ts and payments-db.ts: durable attempts, idempotency,
  events, recovery and projections. Nitro auto-imported exports use payments-specific names.
- products/server/utils/products-payments.ts: trusted order-to-payment bridge and event consumer.
- products/server/utils/products-fulfillment.ts: per-line fulfillment dispatch and durable work.
- Future courses/server/utils/courses-enrollments.ts: reserve/confirm/release seat and grant/revoke/check access operations.

Provider interface: id, capabilities, startHostedPayment(trusted input),
verifyNotification(raw bytes, headers), and optional getPayment/refund/cancel methods.
Only explicitly configured adapters are registered. Unsupported methods fail before network I/O.

Payments service accepts a trusted purchase reference { namespace, id, generation }, an
idempotency key, immutable amountMinor/currency, minimal billing details and a registered return
configuration. The app identity/merchant/environment comes from server config, not the caller.
It returns paymentId, attemptId, state and an optional hosted action. It cannot read an order,
price a cart, reserve stock or create enrollment. Server callers must authorize the purchase.

Financial events carry eventId, paymentId, purchase reference, state/version, amount/currency
and timestamp. No raw provider body, card token or unnecessary billing data leaves payments.
The products consumer checks the bound paymentId, generation, totals and supported state before
updating its order. A provider webhook can never name an arbitrary function or event consumer.

Financial states: starting, requires-action, pending, paid, failed, cancelled, refunded,
disputed, unknown. Authorization alone is not paid. Order fulfillment and course access are
separate states; neither implies the payment was successful.

## Persistence and cross-layer recovery

Payments owns a separate ${dbLoginPrefix}-payments database and payment document kind, with
attempts, immutable expected amount/currency, provider/environment/POS bindings, transaction IDs,
event deduplication and a durable outgoing-event queue. Products orders retain only payment
references, a safe financial projection and pending fulfillment work. Financial records are
not embedded in product order documents. This separate store is justified by independent
lifecycle, permissions, recovery and reuse; it does not introduce unrelated kinds into products.
Courses will own its enrollment/progress records; products never writes those documents directly.

Use a deterministic payment intent identity scoped to merchant/application, purchase namespace,
purchase ID and generation. The order first records its frozen generation, totals and payment
intent reference with a CouchDB revision claim. Payments then creates/loads that intent using
the same identity. A crash before the order records the returned paymentId must be recoverable
by reusing that reference, never by creating another intent. Reject changed request fingerprints.

Persist an attempt before contacting the provider. A revision-based claim allows only one
start. A timeout/crash after sending makes the outcome unknown; no blind retry, fallback or
new payable attempt. A valid callback can bind a missing provider transaction ID once, only
with exact intent/attempt, merchant, currency and amount matching. Reject later mismatches.

Persist financial state and its outgoing event atomically in the same payment document before
acknowledging a webhook. Deliver events at least once to registered server-side consumers.
Products atomically records event deduplication, projected payment version and fulfillment
intent in the order; acknowledge delivery only after this durable write. A crash between the
consumer write and acknowledgement is a harmless replay. Ignore stale state regressions;
contradictory/fraud/dispute events enter review rather than silently granting/revoking goods.

No cross-database atomic transaction is assumed. Course enrollment consumes a deterministic
grant key based on order line, offering and attendee. A crash after granting access but before recording
fulfillment completion replays that key and returns the existing result. Events represent
versioned desired access state: a delayed grant must not override a newer revocation. Failed
course delivery keeps the paid order visibly pending fulfillment, without charging again.

Bound histories and queue batches. Never discard undelivered events or reuse idempotency keys
after cleanup. The implementation plan must specify compact deduplication/watermark retention
and safe cleanup after acknowledgement. Fail into review when bounds are exceeded.

## Stock, fulfillment and refunds

Products reserves physical stock before publishing a payment link, through
planStockChanges → saveOrderFromBody. Harden that shared service with durable operation IDs,
per-product applied-operation markers and revision fencing; all writers honor pending work.
A retry after any crash must neither reduce nor restore twice. No course line moves physical stock. Before payment, products also asks the course adapter
to reserve offering seats idempotently. A partial mixed-cart reservation failure compensates
completed holds before exposing any payment link. Courses confirms seats on verified payment;
reservation release uses the same remote-payment uncertainty rules as physical inventory.
Rescheduling/cancellation must preserve the purchased offering reference and trigger an explicit
customer-resolution policy, not silently move attendees to another edition.
Do not hold a remote network request inside an unbounded order lock.

Successful payment lets products dispatch per-line fulfillment: physical delivery remains
pending until shipped/completed; course purchase fulfillment completes after courses confirms the seat/enrollment
and required access grant; actual attendance and learning progress are tracked separately. Mixed orders complete only when every line completes. Financial success must never
be reported as fulfillment success while access delivery is failing.

NETOPIA cannot be assumed to cancel remotely after a local 15-minute deadline. Mark overdue
attempts for review; release stock only after final provider evidence or an audited manual
resolution. A late paid event after release requires reconciliation, not silent fulfillment.

A refund updates financial state only in payments. Products applies an explicit policy:
- Physical goods: no automatic restock; an admin records an actual return.
- Course access: proposed default is revoke the grant funded by that order after a confirmed
  full refund, preserving progress/history. Revoke only that grant: another valid purchase or
  manual grant can keep access active. This policy is snapshotted at purchase. Releasing an offering seat is separate from revoking
  digital access: courses applies its recorded cancellation/cutoff policy; an attended seat
  must not be returned to capacity as though the session had not happened.
- Disputes/chargebacks: enter review; suspension is a separate audited command, not a generic
  provider-status-to-course-status mapping.

The existing refunded order status releases stock, so gateway refund callbacks must not set it
automatically. Keep financial projection separate; the explicit full-return command restores
only physical lines. Financial refunds and course revocation must work without that stock action.

After initiation freeze order lines, quantities, prices, shipping, currency, beneficiary and
billing/shipping addresses while starting/pending/unknown/paid. Reopen commercial edits only
when all attempts are conclusively unpaid and no operations remain pending; increment generation.
Refunded paid snapshots remain immutable. Generic admin PUT cannot mark gateway payments paid,
refunded or bypass the dedicated commands. Legacy manual orders remain supported.

## Routes and deployment boundary

Payments owns public POST /api/payments/v1/webhooks/netopia, replacing the earlier proposed
/api/shop/v1/webhooks/netopia. Add only explicitly registered providers later; no legacy alias.
It is server-to-server, requires signature verification, and must not be behind an interactive
Cloudflare Access challenge. Keep the exact webhook allowlisted on public ingress.

Payments administration uses /api/admin/payments; products order actions remain under
/api/admin/products; future course administration uses /admin/courses and /api/admin/courses.
All are covered by the existing Caddy /admin and /api/admin prefix block. No public refund,
manual-resolution, recovery or arbitrary-order payment-start endpoints.

Products order routes (base /api/admin/products/orders/:number):
- GET /payments: attempt summaries and capabilities.
- POST /payments: authorized start using _rev, provider and Idempotency-Key; no amount input.
- POST /payments/:attemptId/reconcile: supported provider lookup or explicit unsupported.
- POST /payments/:attemptId/manual-resolution: audited evidence, reason and expected revision.
- POST /payments/:attemptId/refund: supported full refund, durable intent, no unsafe retries.
- POST /return: explicit physical restock after full refund; idempotent and revision-checked.

These commands call the payment service through the products bridge; one command path owns
commercial permission checks. Payments exposes GET /api/admin/payments/:id for inspection and
POST /api/admin/payments/recover for recovery, not a duplicate unbound financial command API.
Products exposes POST /api/admin/products/payments/recover for commerce recovery. Existing
application admin roles remain required even after passing Cloudflare Access.

The storefront return page is configured by the consuming app. Browser redirect/cancel values
are never payment evidence. Private checkout reads continue under the shop API with session
ownership; a webhook or public course slug is not an access credential.

## Configuration and security

Private runtimeConfig.payments: enabled=false, defaultProvider, publicBaseUrl, registered
return destinations, and netopia.environment/apiKey/posSignature/notificationPublicKey.
Environment overrides use NUXT_PAYMENTS_*, not NUXT_PRODUCTS_PAYMENTS_*; credentials are never
in public config. Products owns commerce/fulfillment settings, courses owns access policy.

Fixed HTTPS provider API hosts, bounded transport/body sizes and timeouts, strict runtime
schemas, safe integer minor units, supported currency and explicit country conversion.
Verify RS512, issuer, POS audience, timestamps and original-body SHA-512 binding. Pin trusted
redirect hosts per environment. Never infer callback URLs from Host headers or log raw payloads.
Sandbox verifies actual timestamp units, acknowledgement/retry behavior and redirect hosts.

Future courses must enforce learner access on every lesson/material request; hiding pages is
insufficient. Paid material URLs must not be public permanent links. Enrollment checks or
short-lived authorized media delivery belong to courses, not payments. Access-revocation delay
and any issued media URL expiry must be documented before course launch.

## Recovery and acceptance

Payments registers payments:recover to resume local durable processing and redeliver financial
events. Products registers products:payments:recover for order synchronization and fulfillment.
The future courses adapter exposes replay-safe grant/revoke operations. The consuming project
schedules recovery at least every minute; verify restart recovery without another webhook.
Expose last run, oldest pending work and failures; multiple instances use durable fencing.
Unknown remote starts need reconciliation, not automatic resend by the worker.

Tests must cover independent payments usage with no products/courses imports; fake second
provider compatibility; invalid signatures/totals; duplicate/out-of-order notifications;
timeout and crash boundaries; events lost between databases; stale admin edits; no duplicate
stock movement; refund without restock; and unsupported provider operations.

Course adapter contract tests use a test-only fake: duplicate grant, revoke-before-grant,
another active grant surviving refund, mixed-order partial fulfillment and unavailable adapter.
Course tests must also cover the last seat under concurrency, partial reservation compensation,
different editions of the same course, purchaser/guardian authorization and cancellation cutoff.
Actual course authorization/media tests belong to the later course implementation. Extend the
public shop DTOs and validators for optional physical shipping and authenticated course
beneficiaries then; current shipping-required DTOs are not course-ready.

No live transactions during implementation. Enable production only after merchant sandbox
verification, durable recovery tests, callback routing and admin-origin isolation pass.

## Implementation order

1. Independent payments layer: types, registry, NETOPIA hosted adapter and contract tests.
2. Payment persistence, webhook verification and durable event delivery/recovery.
3. Products bridge, immutable purchase generations and crash-safe physical stock mutations.
4. Admin payment/recovery controls, configuration and Caddy documentation.
5. Public shop checkout/catalog implementation (separate scope).
6. Courses layer, course-access product model, authenticated checkout and real fulfillment
   adapter (separate scope; do not enable course sales before all these are ready).

The first four stages implement payment support for existing orders. Later stages reuse it
without importing course or stock rules into the financial layer.

## Reference projects and mapping acceptance

References supplied by the user: physical catalog/inventory from https://lvenr.ro/ and courses
from https://paleologu.com/. Public pages inspected on 2026-11-14 establish catalog structure,
not authoritative stock counts, export availability or authorization to transact on either site.
Use isolated fixtures; no live orders, reservations, customer migration or inventory mutation.

LVenR sample: [Crema Lotus](https://lvenr.ro/product/crema-lotus-cu-textura-de-inghetata/)
shows Gramaj variants (5/18/30/60/100 gr), RON pricing, categories and tags. Map it to a variable
physical product with per-variation price/stock tests. Keep content grams separate from shipping
weight. Unknown SKU, stock or variant price data must stay unknown until an authorized export
provides it; never invent stock from a storefront Add to cart button. The homepage also offers
gift cards and services: these are not physical-inventory fixtures or implicitly supported scope.

Paleologu sample: [Retorica la zi](https://paleologu.com/curs/retorica-la-zi-curs-online-casa-paleologu-theodor-paleologu-analiza-discurs-contemporan-public-speaking-comunicare)
lists separately paid dated webinar editions and available seats. Map the shared topic to Course,
each purchasable edition to Offering, and each commercial offer to Product. Do not treat a
recurring schedule as subscription billing. Public seat numbers are observations, not test truth.

The [children's Christmas course](https://paleologu.com/curs/curs-pentru-copii-decembrie-religie-ortodox-catolic-protestant-evanghelie-nasterea-domnului-craciun-sarbatoare-casa-paleologu-joshua-pandele-pictura-arta-istoria-artei)
shows an in-person edition containing multiple meetings, an age range and an early-booking
price deadline. One offering may therefore contain multiple sessions; attendance is not a
shipping method. Pricing windows belong to products and must be evaluated server-side with
a defined timezone. Guardian/attendee support and scheduled pricing are required before claiming
full mapping of this example. Scholarships, travel offerings and books require separate scope
decisions; they are not automatically included by using the site as a course reference.

Keep stable source identifiers and source URLs in an explicit import mapping (including variation
and offering IDs), independent of mutable titles/slugs. Preserve the snapshot timestamp and
source provenance. Plan export/import and inventory reconciliation separately; this revision
creates neither a scraper nor live synchronization. Course admin data is authoritative for
capacity; product data is authoritative for prices; payments is authoritative for financial state.
