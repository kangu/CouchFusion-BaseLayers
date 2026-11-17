# Courses, bookings and attendees simplification

## Delivered
- Course = reusable teaching content; edition = schedule and capacity; enrollment = one participant's place/access; booking = organizer and independent payment state.
- Bookings are embedded beside enrollments in the edition document. Seat allocation, group changes and payment binding retain one CouchDB CAS boundary. No extra database or eventually consistent seat counter.
- Admin creation accepts an existing account OR organizer name/email. Accountless self registrations can receive a signed access invitation after confirmation; email delivery remains opt-in.
- Enrollment origin is preserved when payment begins. Enrollment state (requested/held/active/cancelled/revoked) and booking payment state (unpaid/pending/paid/review) are separate. Confirmed complimentary places remain unpaid.
- Pending payment protects edits. Once settled, attendee corrections use the normal editor without altering payment state; later reversal still applies to the corrected enrollment.
- `fulfillGroup` is the sole grouped fulfillment path. Removed `fulfillManual`; existing participants are supplied as enrollment targets to the same operation used by public checkout.
- One link per booking, covering its eligible participants. An unpaid booking can receive an extra guest. Pending/paid bookings cannot silently gain extra people; create another booking. Frozen checkout amount and verified callback behavior are preserved.
- One centered native dialog opens directly from both the global attendee directory and a course roster. Two steps: Participant and Registration. Activity separately shows payment, invoice and notification state, and payment-link controls. Final invoices have a PDF entry point.
- `CoursesAttendeeDirectory` implements both attendee lists. `useCoursesList` centralizes debounced search, local storage, pagination reset, retained results and one batched refresh. `CoursesListPager` is shared with the course catalog; multi-checkbox search controls remain shared.
- Removed obsolete per-course roster endpoint `/api/admin/courses/catalog/:id/attendees` and duplicate `roster_by_course` / `attendee_directory` views. Global and scoped lists use `/api/admin/courses/attendees`.

## CouchDB query behavior
`attendee_sorted` emits projected rows with course/edition scope, attendance status, participation type and name/created/updated sort keys, plus `_count` reductions. Unfiltered and single-scope list pages read only the selected page plus counts. Multi-select branches merge bounded sorted candidates. Course and edition options come from small label projections; no full offering/lesson documents are loaded for attendee rows.

Arbitrary text search and course-title ordering remain residual operations, capped at 2,000 candidate enrollments after indexed scope selection. Above that, the API explicitly asks the user to narrow the course/edition selection. Facet lists cap at 10,000 course/edition labels and filter combinations at 100 ranges. This is not a full-text search engine; a separate index would be appropriate if broad text search must span much larger datasets. View fan-out trades extra index storage for fast counts/filter/sort queries while keeping enrollment writes atomic.

## Test-data handling
The local one-off script `apps/paleologu-com/scripts/normalize-test-bookings.ts --apply` normalized two existing test editions to booking records. No records were deleted and no payment-backed records needed conversion. This is not a runtime migration framework. Old test payment links using the previous enrollment-level schema must be regenerated; malformed/old links fail closed.

## Verification
- Courses: 83 tests passed, including real ephemeral local CouchDB integration, sorted/multi-select pagination and shared modal open/edit/close.
- Payments: 33 tests passed, including real ephemeral local CouchDB, group payment links, capacity, idempotency, token expiry, paid corrections and reversal.
- App configuration: 3 tests passed.
- Production build and smoke checks passed during verification; final build repeated after cleanup.
- No real NETOPIA transaction, SmartBill issuance, email send or browser visual verification was performed.

## Remaining deployment prerequisites
NETOPIA remains the existing sandbox-only adapter and requires its configured credentials/public HTTPS callback origin. SmartBill issuance and email sending retain their explicit enablement. Course editions need an appropriate priced product for paid checkout. Expired links do not release existing manual reservations or cancel already initiated provider payments. Ambiguous provider starts require reconciliation rather than another charge.
