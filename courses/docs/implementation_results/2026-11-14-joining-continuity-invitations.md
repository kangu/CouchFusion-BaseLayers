# Joining continuity and recipient invitations

Implemented in the courses layer and paleologu-com consumer.

## Behavior
- Anonymous enrollment submission preserves a whitelisted draft in sessionStorage for 30 minutes
  and redirects to login. The restored form needs explicit submission. Successful registration
  or discard clears the draft; the booking ID survives the handoff for retry safety.
- Consumer-specific Romanian login captures the return path once, avoiding duplicate redirect
  cookie consumption. It uses the inherited password-login API and auth store.
- Organizer can generate/copy/renew a personal invitation for an active gift/guest with email.
  The recipient explicitly accepts in an authenticated account. The existing enrollment gains
  recipientUserId; organizer management remains. No new seat or attendance record is created.
- Signed HMAC-SHA256 links expire after seven days. Nonce/expiry/eligibility are verified inside
  the same offering CAS write as the claim. Concurrent claims have one winner; retry by that
  winner is idempotent. Identity corrections remove recipient access; revoked/cancelled seats
  cannot expose materials. Recipient lookup uses the existing user index, extended to both accounts.
- Invitation links use fragments, immediately removed from the address bar. Token handoff uses
  tab-local storage with a 30-minute expiry, never the redirect cookie or a GET query.
- Notification retry queues a new course-access-invitation template. It checks the current email
  event version before making an invitation, preventing stale recipient notifications from
  carrying a new recipient's link.

## Local configuration
Explicitly ran scripts/setup-course-invitations.mjs: provisioned a random private signing key
and localhost site URL in cf_env_paleologu-com, preserving any existing values. Seeded the new
invitation template and preserved the original three templates. No credentials printed.
Email remains disabled; no real emails sent. No users or real enrollments created or changed.
Production requires NUXT_COURSES_INVITATION_SECRET and NUXT_COURSES_SITE_URL using HTTPS.

## Validation
- 78 courses tests passed across 15 files with COURSES_COUCHDB_TEST=1, including real isolated
  CouchDB view/index behavior, claim races, tamper/expiry/renewal, recipient correction,
  draft lifetime and validation, and UI login/restore/claim interaction tests.
- Three consumer configuration tests passed.
- Consumer production build passed. Dev server stopped during build to avoid shared .nuxt
  artifacts corrupting its live module graph, then restarted on port 4130.
- Live browser: anonymous invitation prompts for login, return cookie contains only
  /cont/invitatie, fragment removed, claim retained across navigation, login form renders,
  authenticated invalid token is rejected, My Courses renders without an overlay.
- Successful login/claim browser flow with a second real user's credentials was not exercised;
  successful claim and access are covered by service and CouchDB integration tests.

## Remaining boundaries
No public account registration: users need an existing account. The login page explicitly says
new accounts are provisioned by the team. No payment checkout, payment worker, reservation expiry,
refund automation, or actual email-delivery verification is included in this phase.
