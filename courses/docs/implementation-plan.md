# Courses implementation plan

User authorized implementation and a new dummy consumer at apps/paleologu-com.
Implement a reusable Nuxt 4 layer. Authenticated CouchDB session names are stable user IDs.
Use a separate courses database. One offering document owns its enrollment ledger so capacity
changes and grants are atomic under CouchDB revisions. Published projections exclude all
personal records, meeting links, lesson bodies and persistence metadata. Plain text content
is escaped by Vue; no raw HTML rendering. No live website data mutation or production seeding.

## Interfaces

utils/types.ts is the shared contract. Admin base /api/admin/courses:
GET/POST /catalog, GET/PUT /catalog/:id, GET/POST /instructors, PUT /instructors/:id,
GET/POST /offerings, GET/PUT /offerings/:id,
POST /offerings/:id/enrollments, PUT /offerings/:id/enrollments/:enrollmentId.
Writes require _rev for existing documents. Archive through status; no destructive deletion.
List responses {items,nextCursor}; detail/write responses {course}, {instructor}, {offering}.
Offering filter ?courseId=. Admin enroll body {userId,attendeeName,guardianConfirmed,status,
reference,reason,_rev}; update {status,reason,_rev}. No paid claim from public input.

Public GET /api/courses/v1/catalog (cursor,limit,search,category),
GET /api/courses/v1/catalog/:slug => {course,offerings},
GET /api/courses/v1/instructors => {items,nextCursor}.
Authenticated GET /api/courses/v1/me => {items,nextCursor};
POST /api/courses/v1/offerings/:id/enrollments {attendeeName,guardianConfirmed} => {enrollment};
GET /api/courses/v1/offerings/:id/access => CourseAccess;
PUT /api/courses/v1/offerings/:id/progress {lessonId,completed} => {enrollment};
POST /api/courses/v1/offerings/:id/cancel => {enrollment} (requests only, no paid-seat release).
An optional enrollmentId query selects a guardian's attendee record for access/progress/cancel.

Server-only fulfillment API reserves/confirms/releases a seat by trusted operation reference
and monotonic version. It is not a public payment endpoint. No auto-expiry of remote-payment holds.
Paid/manual-request registrations are requests until an admin records external evidence and
activates them; free adult registrations may activate atomically. Child requests need admin
verification before activation. This is truthful enrollment management, not a fake payment gateway.

## Tasks and verification

1. Domain types/validators/projections and lifecycle: tests for publication, bounded values,
   timezone/intervals, capacity, duplicate grants, progress authorization and stale event versions.
2. CouchDB repository and HTTP routes: optimistic concurrency tests and unauthorized/non-admin,
   CSRF, private projection, stale revision and pagination checks. Isolated test DB only.
3. Admin Vue screens: catalog editor, offerings/session editor, instructor manager, enrollment
   management. Labels, error summaries, loading/empty/error states, guarded submissions.
4. Reusable catalog/detail/learner components with slot/emit integration boundaries; no public
   global CSS and no embedded checkout assumptions. Test template compilation and projection use.
5. apps/paleologu-com consumer: admin/auth/db/courses extensions, simple Romanian pages and
   documented CouchDB config bootstrap. Explicit fixture seeding command, never auto-seed.
6. Run layer tests, test consumer production build and independent security/code review; fix
   findings and document actual verification and remaining external payment/media integration.

## Review focus

Last-seat concurrency; forged public enrollment status; stale grants after revocation;
private materials leaking through SSR/public endpoints; app integration without global auth bypass.
