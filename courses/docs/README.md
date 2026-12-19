# Courses for CouchFusion

Reusable Nuxt 4 layer for the Paleologu course catalog, dated offerings, instructors,
registration and learner access. The dummy frontend is `apps/paleologu-com`.

## Install in a frontend

```ts
export default defineNuxtConfig({
  extends: ['../../layers/admin_workspace', '../../layers/auth', '../../layers/database', '../../layers/courses'],
  runtimeConfig: {
    dbLoginPrefix: 'paleologu-com',
    courses: { allowedOrigins: 'https://paleologu.com,https://admin.paleologu.com' },
  },
})
```

Use the consuming project's CouchDB `cf_env_<app>` startup configuration. Flat keys:
`NUXT_COURSES_ALLOWED_ORIGINS` (comma-separated exact origins),
`NUXT_PUBLIC_COURSES_LOCALE`, `NUXT_PUBLIC_COURSES_TIMEZONE`.
Bootstrap DB credentials remain server-side (`COUCHDB_URL`, `COUCHDB_ADMIN_AUTH`).
Database `<dbLoginPrefix>-courses` is created on first API use and explicitly restricted to
CouchDB server administrators. Never expose a database proxy or the raw DB on the public site.
The layer's HTTP APIs use the application's AuthSession; admin APIs require the `admin` role.

Include these components explicitly; replace their presentation later without replacing data:

```vue
<script setup lang="ts">
import CoursesCatalog from '#courses/app/components/courses/CoursesCatalog.vue'
import CourseDetail from '#courses/app/components/courses/CourseDetail.vue'
import CoursesMyLearning from '#courses/app/components/courses/CoursesMyLearning.vue'
</script>
<template>
  <CoursesCatalog course-base-path="/curs" />
  <!-- On /curs/:slug: <CourseDetail :slug="String($route.params.slug)" /> -->
  <!-- On an authenticated learner page: <CoursesMyLearning /> -->
</template>
```

The public components have scoped styles, slot/emit extension points, and Romanian copy.
They are ordinary Vue components; a Content node-editor integration can wrap them. The layer
does not replace a consuming app's home page, login page or public router.

## Admin workflow

Pages are under `/admin/courses`: catalog, new/edit course, instructors, offerings, and
new/edit offering. All pages use admin_workspace and auth/role-auth middleware.

1. Create instructors; publish those whose profiles may appear publicly.
2. Create a course with title, permanent slug, description, audience, category, instructors
   and optional lesson materials. Published lesson *titles* are public; bodies are private.
3. Create an offering linked to the course. Add dated sessions using explicit ISO timestamps
   with an offset (for example `2027-01-15T18:00:00+02:00`), delivery mode, timezone and capacity.
   Meeting URLs are HTTPS and private. Location text is public, so do not put meeting secrets there.
4. Open registration. Free adult offerings grant an available seat atomically. Request-mode
   offerings collect requests for manual approval. Child requests always await admin approval.
5. In the offering roster, verify the attendee/guardian, record the evidence/reason and activate
   an enrollment. Held and active records consume one seat. Requests do not reserve seats.
6. Learners see only their own records and their attendees. Active enrollment unlocks lesson
   bodies and meeting links. Revocation/cancellation denies subsequent protected reads while
   preserving progress. Offering cancellation blocks access; closing registration does not.

Existing edits carry `_rev`; stale edits return 409. Offering seat capacity and enrollment
ledger share one CouchDB document, so concurrent last-seat changes cannot both succeed.
There is no hard-delete endpoint; archive courses/instructors and close/cancel offerings.
Course slugs are permanent. An offering cannot be moved to another course.

## API catalog

All list APIs use `limit=1..50` (default 20), opaque-to-client `cursor`, and return
`{ items, nextCursor }`. Cursor is the last scanned immutable ID. Catalog text filtering scans
at most 200 rows per call; an empty filtered page can still carry a next cursor. Follow it.

| Access | Method/path | Result |
| --- | --- | --- |
| Public | GET `/api/courses/v1/catalog` | Published catalog; search/category filters |
| Public | GET `/api/courses/v1/catalog/:slug` | `{course,offerings}`; no private materials |
| Public | GET `/api/courses/v1/instructors` | Published instructor profiles |
| User | GET `/api/courses/v1/me` | Own enrollments; no other customer's records |
| User | POST `/api/courses/v1/offerings/:id/enrollments` | Request/free registration |
| User | GET `/api/courses/v1/offerings/:id/access` | Active enrollment's materials and sessions |
| User | PUT `/api/courses/v1/offerings/:id/progress` | `{lessonId,completed}` |
| User | POST `/api/courses/v1/offerings/:id/cancel` | Cancel an unconfirmed request |
| Admin | GET/POST `/api/admin/courses/catalog` | List/create courses |
| Admin | GET/PUT `/api/admin/courses/catalog/:id` | Read/update course |
| Admin | GET/POST `/api/admin/courses/instructors` | List/create instructors |
| Admin | GET/PUT `/api/admin/courses/instructors/:id` | Read/update instructor |
| Admin | GET/POST `/api/admin/courses/offerings` | List/create offerings; courseId filter |
| Admin | GET/PUT `/api/admin/courses/offerings/:id` | Read/update offering |
| Admin | POST `/api/admin/courses/offerings/:id/enrollments` | Manual enrollment with `_rev` |
| Admin | PUT `/api/admin/courses/offerings/:id/enrollments/:enrollmentId` | Roster update with `_rev` |

User access/progress/cancel accept `?enrollmentId=` to select one attendee owned by the session.
Writes require same-origin JSON and reject bodies over 256 KiB. Configure allowedOrigins when
TLS terminates at a proxy. Responses are no-store, including public responses with seat data.
Admin denial is 404; unsigned user requests are 401; validation is 422 with `data.errors`,
conflicts 409, CSRF rejection 403 and oversized bodies 413. A per-user process-local write
limit backs up deployment-level distributed rate limits; it is not a substitute for them.

## Commerce integration boundary

No NETOPIA payment gateway, prices, taxes, refunds or checkout is faked by this layer.
An optional offering `productId` binds to the future products checkout. Such offerings cannot
use free registration. Product prices must be resolved by the commerce frontend/service.
Request-mode enrollment is operational for manually verified payments or scholarships; it
must never be labelled an online payment. Payments remains a separate implementation.

Trusted server code uses `getCoursesService().fulfill(offeringId, input)` with
`{reference,version,userId,attendeeName,guardianConfirmed?,action}`. Actions: hold, confirm,
release, revoke. Persist a stable order-line reference and monotonically increasing version.
Confirm requires a held seat. Duplicate/older versions do nothing; a changed identity under a
reference fails. Manual reference collisions fail. There is deliberately no public fulfillment
endpoint. The commerce worker must verify payment/order ownership and retry durable commands;
this layer does not pretend to be that worker. No remote-payment hold expires automatically.

## Limits and safety

Offering history is capped at 2000 enrollment records; at most five self-service attendee
records per user/offering. Courses have at most 100 lessons; offerings at most 100 sessions.
Public detail currently returns up to 200 non-draft offerings (admin lists remain paginated).
Course summaries/descriptions, instructor biographies and lesson bodies support sanitized HTML
through the content layer’s Tiptap editor. Titles and other metadata remain plain text.
Server saves and SSR/client display use a strict allowlist; scripts, embeds, images, inline
styles and unsafe links are removed. Existing plain text remains readable with line breaks.
No upload endpoint is added.

Guardian confirmation is a requester's declaration; an administrator must verify it before
activating child enrollment. The operator is responsible for account identity and guardian
verification; the code does not claim a checkbox establishes legal guardianship. Admin APIs
must be behind the private admin host; all public API ownership checks still apply.

Meeting URLs are disclosed only after access checks. Once a user has received an external
meeting URL, revoking enrollment cannot revoke that external credential: configure provider
waiting rooms/participant authentication. Paid downloadable media and signed streaming URLs
are not implemented; lesson texts are served through the protected API.

## Local demonstration and tests

See apps/paleologu-com/README.md. Provision a normal application user with admin role using
your existing auth administration, then open `/login` and `/admin/courses`.
Do not put real customer data into demo fixtures.

```sh
cd layers/courses
node scripts/seed-demo.mjs                # prints fixture plan, performs no writes
# Explicit local admin session supplied in env; writes only to localhost:
node scripts/seed-demo.mjs --write
bunx vitest run --config vitest.config.ts
COURSES_COUCHDB_TEST=1 bunx vitest run --config vitest.config.ts
```

The optional real DB test creates a unique `courses-test-<uuid>-courses` database, verifies
capacity/security/indexes, then deletes only that test database. It never mutates the reference
websites or production inventory. The seed importer does not overwrite an existing demo slug.
References: https://paleologu.com/ (course/offering structure); https://lvenr.ro/ applies to the
separate physical-products layer. No live catalog migration has been performed.

## Proxy split

`examples/Caddyfile` provides a public API allowlist and a loopback admin listener for
Cloudflare Tunnel. It also excludes inherited administrative interfaces such as
`/api/datasync/*` and `/api/users`, which are outside the new admin prefix. Apply Cloudflare
Access to the entire admin hostname and keep the Nuxt port private. Configure both HTTPS
origins in `NUXT_COURSES_ALLOWED_ORIGINS`. This is a deployment template, not applied config.

## Rich-text editor dependency

`CoursesRichTextField` imports the content layer’s `ContentRichTextField` directly; extending
the whole content layer is unnecessary. The consumer provides compatible Tiptap v2 core, pm,
vue-3, starter-kit, extension-link, and DOMPurify packages. Paleologu’s config aliases these
packages to its own node_modules for consistent cross-layer resolution. The courses layer
depends on sanitize-html for matching server/client allowlist rendering. Tests of the shared
editor resolve Tiptap from the paleologu-com integration consumer; install its dependencies first.

The shared editor has optional debounceMs (default 250), disabled and ariaLabel props. Course
forms use debounceMs=0 so immediate Save includes the last keystroke. Existing consumers keep
their default update timing. Rich text does not change protected lesson access rules.

## Admin catalog overview and filters

`GET /api/admin/courses/catalog/table` returns paginated overview rows with lector names,
start/end date-times, distinct teaching-day count, delivery mode, and publication state.
It accepts `search`, `instructor` (ID or `unassigned`), `category`, `status`, `audience`,
`mode`, `schedule` (`upcoming`, `past`, `unscheduled`), `dateFrom`, `dateTo`, `minDays`,
`maxDays`, `sort`, `page`, and `limit` (1–50). Empty filters match all values. Sorts:
`relevance`, `title-asc`, `title-desc`, `start-asc`, `start-desc`, `days-asc`, `days-desc`,
`updated-desc`. Stable tie-breaks use title then ID; missing schedules sort last.

Search is accent-insensitive and token-based, with prefix matches and bounded typo tolerance
(including adjacent transpositions). It covers titles, slugs, categories and lector names.
All filters and sorting apply before pagination. Date bounds apply to the edition's start
calendar date in its timezone; day count is distinct session-start calendar dates, not elapsed
calendar span. Every schedule filter must match the same edition. The displayed edition is
the earliest future/ongoing match, otherwise the most recent past match. Draft and cancelled
editions do not count as scheduled. Missing dates and lector assignments are shown explicitly.

The admin courses page no longer shows start, end or day columns, nor date/day sorts or filters:
those are edition data and live in the editions table below. The API still accepts them. The
page clears saved `start-*`/`days-*` sorts and date/day filters when it restores state. Each row
has `editionCount` (every edition of the course, of any status) and `upcomingCount` (editions
that are not cancelled and have a session that has not ended yet). The page shows both in an
*Ediții* column that links to `/admin/courses/offerings?course=<id>`.

## Admin editions table

`GET /api/admin/courses/catalog/editions` returns every edition (course session), filtered,
sorted and paged on the server from the same `admin_overview` rows (`utils/admin-editions.ts`).
Each edition has one `timing`:
- `ongoing`: the first session has started and the last has not ended.
- `upcoming`: the first session is still in the future.
- `unscheduled`: no sessions.
- `past`: every session has ended.

Each row has course title, category and lectors, first start, last end and next session.
It also has distinct days, meetings, `capacity`, `occupied` (active + held) and `requested`.

Filters:
- `search`: fuzzy, over edition, course, category and lectors.
- `timing`, `status` (`draft`/`open`/`closed`/`cancelled`), `mode`, `categories`.
- `instructor` (ID or `unassigned`) and `course`.
- `dateFrom`/`dateTo`: the start date in the edition's timezone.
- `page` and `limit` (1–50).

Values within one filter combine with OR; different filters combine with AND.

Sorts:
- `timeline` (default): ongoing and upcoming by nearest start, then unscheduled, then past
  with the most recent first.
- `start-asc`/`start-desc`, `days-asc`/`days-desc`, `title-asc` and `occupancy-desc`.

`timingCounts` gives how many editions each timing would return under the other filters, for
quick-filter chips. `facets` lists lectors, categories and the courses that have editions.
`capacity` was added to the `admin_overview` view for this table. App state helpers are in
`app/utils/courses-editions-state.ts`.

The private `admin_overview` CouchDB view emits only list metadata. It excludes lesson text,
meeting URLs, enrollments and payment references. The overview reads at most 10,000 projected
course/instructor/offering rows; exceeding that returns an explicit error, never partial
search results. Larger installations should use a dedicated indexed search service.

### Catalog preferences and category selection
The admin catalog persists filter criteria, sorting, page size and page in browser localStorage under `courses-admin:catalog:v1`. Invalid or unavailable storage falls back to defaults. Reset replaces saved preferences. No catalog records or authentication data are stored. Preferences are scoped to the browser origin.

`GET /api/admin/courses/catalog/table` accepts repeated `categories` query parameters (up to 50 strings, 120 characters each). Selected categories are combined with OR; other criteria use AND. The legacy single `category` parameter remains supported when `categories` is absent. The searchable checkbox dropdown retains selections while searching. Previous/next controls accompany page size, with full navigation below the table.

Lector illustration uploads use the optional `imagekit` layer's authenticated upload API, with a 5 MB client limit (SVG/PNG/JPEG/WebP). The Paleologu consumer includes that layer. Configure `imagekit_public_key`, `imagekit_private_key`, and `imagekit_url_endpoint` in `cf_env_paleologu-com` and restart before uploading. The URL field remains available. SVGs render through `<img>`, never inline HTML, with `object-fit: contain` to preserve illustrations.

## Course attendees and group bookings

Use the **Participanți** links in `/admin/courses` or **Gestionează participanții** in a course editor. The roster page `/admin/courses/attendees/:courseId` lists all editions or a selected edition, with cursor-based Previous/Next navigation. Add an edition first when a course has none. Add an attendee by selecting an existing site organizer account; search matches the beginning of the account/email. The organizer may register themselves, a gift recipient, or additional guests. Admins can edit attendee name, recipient email/message, participation type, status, and guardian confirmation; each save requires a reason and the offering revision. Payment-backed records remain owned by commerce fulfillment. Cancellation/revocation retains history and releases held/active seats.

Private APIs (admin session, no-store):
- `GET /api/admin/courses/accounts?search=...`: 20 account IDs at most; `_users/_all_docs` prefix range, `include_docs=false`, no credential documents returned.
- `GET /api/admin/courses/catalog/:id/editions?cursor=...&limit=...`: compact edition metadata/counts, default20 max50.
- `GET /api/admin/courses/catalog/:id/attendees?offeringId=...&cursor=...&limit=...`: compact roster projection, default20 max50, opaque key cursor.
- Existing revision-protected offering enrollment POST/PUT routes handle writes. Account existence and app prefix are checked before manual creation.

Public enrollment POST additionally accepts `{bookingId, attendees:[{attendeeName, participation:'self'|'gift'|'guest', attendeeEmail?, giftMessage?, guardianConfirmed?}]}`. One to five attendees are saved in one offering CAS operation; insufficient capacity or invalid entries abort the entire group. A booking ID makes retrying the same submission idempotent. Gift recipients require an email; every child requires guardian confirmation. Paid/request-mode courses remain pending until confirmed; this feature does not process payments. Legacy single-attendee requests remain compatible.

The organizer's authenticated account owns all bookings, including gifts/guests. Confirmed gift/guest recipients with an email may claim personal course access using a signed invitation and their own authenticated account. The organizer retains management; a claim adds no seat. An email address alone never grants access.

### CouchDB read behavior

`admin_overview` emits five status counters per offering, never attendee identities, private meetings or full rosters. Course totals aggregate counters from all non-cancelled editions; they count enrollment records, not distinct people across editions. The existing overview uses one bounded projection query (maximum10,000 projected records), with no per-course attendee reads.

`roster_editions` and `roster_by_course` emit compact values; queries use `include_docs=false`, indexed key ranges and `limit+1`. The roster stores two keys per enrollment for all-edition and specific-edition access, never scans unrelated courses, and strips lesson progress. Default roster UI page size20. Full offering documents are loaded only for mutation/CAS capacity checks or the existing offering editor. The existing 2,000-enrollment history limit per offering remains. A future scale beyond that requires a reservation model migration; it is not silently truncated.

### Notifications

Enrollment changes store `emailVersion` / `emailDeliveredVersion` on their offering. The optional consumer notifier queues deterministic delivery IDs and acknowledges only after successful queueing; failures leave a pending version. `pending_notifications` is a compact indexed retry queue. These fields are stripped from public enrollment responses. Notification failures do not roll back enrollment. Status changes made before a retry may coalesce to the latest state. The queue deduplicates per event/recipient; delivery guarantees after queueing belong to the existing email sender.

## Global attendee directory

The top-level **Attendees** navigation entry opens `/admin/attendees`. It shows one row per enrollment across all courses/editions, including draft and cancelled editions (visibly labeled). Search matches name, recipient email, organizer account, course and edition titles, ignoring case and Romanian diacritics. Filters: course, edition, enrollment status and self/gift/guest participation. Sorting: name both directions, enrollment date both directions, last modification, or course title. Criteria and page settings persist per browser origin in `courses-admin:attendees:v1`. Management links open the course roster with the relevant edition selected.

`GET /api/admin/courses/attendees` is admin-only/no-store. It reads `attendee_directory` and `course_labels` in two parallel CouchDB projection queries with `include_docs=false`; no N+1 lookups, credential documents, progress, gift messages or audit reasons are read for this list. Sorting/filtering happens server-side over the compact snapshot before pagination. Snapshot size is explicitly limited to10,000 enrollment records and10,000 courses; larger installations return503 rather than silently omitting records, and should add a dedicated search index. Per-course rosters retain their bounded indexed cursor queries.

The local consumer's explicitly invoked `scripts/seed-dummy-attendees.mjs` creates5 no-role accounts with discarded random passwords and example.invalid addresses, plus5 enrollments across2 draft `[TEST]` editions. Fixed IDs make repeated runs preserve edits and avoid duplicates. Offering `testFixture` is server-preserved, excluded from notification retries, and ignored by the consumer notifier; it cannot be set through the normal offering save API.

### Shared multi-choice filters
Courses and the global Attendees directory use `CoursesMultiSelectFilter.vue`: a compact
trigger with first selected label and additional-selection count, accent-insensitive text
search, native checkboxes, selection clearing, Escape/focus restoration and outside dismissal.
Native popovers use the top layer and CSS anchor positioning where supported; older browsers
use a viewport-clamped positioned panel. Single-value sorting and page-size controls remain selects.

Catalog `instructor`, `categories`, `status`, `audience`, `mode`, and `schedule`, and attendee
`courseId`, `offeringId`, `status`, and `participation` accept repeated query parameters.
Values within a field are ORed; different fields are ANDed. Each field is bounded to 50
nonempty strings of at most 120 characters, with enum validation where applicable. Legacy
scalar parameters and saved scalar preferences remain supported. Changing attendee course
selection clears the edition selection. An unscheduled course can match an unscheduled
selection only when no date, day-count, or delivery-mode constraints require an edition.
The existing compact CouchDB projections and bounded reads are unchanged.


### Sign-in continuity and recipient invitations
The public join form saves a whitelisted draft to sessionStorage only when authentication
is required, valid for 30 minutes. It restores the edition, self/gift/guest details and
idempotent booking ID, but never submits automatically. Successful registration or explicit
discard removes the draft. Passwords are never included. The consumer login captures the
internal return destination once to avoid competing redirects after authentication.

- POST `/api/courses/v1/offerings/:id/invitation`: organizer-only, JSON
  `{enrollmentId, renew?:boolean}`. Active gifts/guests with an email only. Returns a personal
  token and expiry; issuing/renewing places an email version in the existing retry queue.
- POST `/api/courses/v1/invitations/claim`: authenticated, same-origin JSON `{token}`.
  HMAC-SHA256 tokens expire after seven days. Current nonce and enrollment eligibility are
  checked inside the offering CAS mutation. Only one recipient account can claim. Repeating
  a successful claim from the same account is idempotent; another account cannot take over.
- Recipient access uses `recipientUserId` alongside organizer `userId`; `enrollments_by_user`
  indexes both accounts once per offering. Counts and seat occupancy are unchanged. Changing
  recipient identity clears access/invitation state; cancellation/revocation blocks access.
- `CoursesMyLearning` offers generate/copy/renew controls; `CoursesClaimInvitation` is mounted
  at `/cont/invitatie`. Tokens arrive in a URL fragment, are removed from the address bar, and
  survive login in tab-local storage for 30 minutes. Tokens are never in return cookies.
- Configure private `NUXT_COURSES_INVITATION_SECRET` (at least 32 characters, random) and the
  consumer's `NUXT_COURSES_SITE_URL` (trusted HTTPS production origin). Never expose the signing
  key through public runtime config. Key rotation invalidates unclaimed links, not existing
  recipient access. Missing configuration fails closed.
- The new `course-access-invitation` email template provides the claim link. Notification
  retries verify the enrollment email version before creating a link, preventing a stale
  notification from sending a new recipient's invitation to an old address.

The current paleologu-com app has password sign-in, not public account registration. Recipients
need an existing account; account provisioning remains separate. This feature does not implement
payments or enable real email delivery. With email disabled, organizers can copy invitation links.
