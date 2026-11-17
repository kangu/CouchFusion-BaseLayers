# Courses and attendees simplification

Authorized scope: implement the recommended refactor in full. Existing data is test data; no legacy migration framework. Keep imported catalog and unrelated app data intact.

## Design
Course is reusable teaching content. Edition (Offering in existing API paths) is scheduling/capacity. Enrollment is a participant's place and access state. Booking groups one organizer and one or more enrollments with an independent payment state/reference. Bookings live in the edition document alongside enrollments, keeping seat and payment-binding changes within one CouchDB CAS. Enrollment userId remains a denormalized access/index field; optional organizer account is separate from contact details.

One payment fulfillment operation handles both new public bookings and pre-existing admin bookings. Enrollment origin is not changed by payment. Payment-managed bookings protect payment identity while allowing attendee administration through the same service. Payment status and enrollment status are displayed separately. Existing provider verification/outbox and invoice pipeline remain unchanged.

UI: shared native modal dialog, two form steps (Participant and Registration); separate Activity section for payment links and invoice/notification status. Both global directory and per-course roster open the dialog directly. Course context preselects and constrains the edition. Shared list state owns debounce, local storage, page reset and single batched fetch; shared pagination controls.

CouchDB: directory reads use projected views, indexed scope/filter selection, bounded pagination and indexed sorting where possible. Do not fetch full edition documents for directory rows. Preserve multi-checkbox filters and accent-insensitive search. Explicit limits for arbitrary residual text combinations are preferable to unbounded document scans.

## Sequence / verification
1. Domain types, booking normalization and invariants; tests.
2. Unified public/manual payment binding and independent payment state; concurrency and replay tests.
3. Extract shared dialog, simplify form and add activity; UI tests.
4. Reuse directory in roster and shared list controls/state in catalog; indexed query tests with real CouchDB.
5. Run complete courses/payment suites and app tests; fix integration failures.
6. Production build/smoke, documentation and restart dev server.

No real emails, invoices or provider charges are part of verification. No deletion of unrelated data. No new infrastructure or search service dependency.
