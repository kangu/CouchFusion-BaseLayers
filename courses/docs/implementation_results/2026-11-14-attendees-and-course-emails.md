# Attendee management and course email integration

Implemented course-level attendee directory, indexed/paginated reads, per-course status counts, existing-account lookup, add/edit/cancel/revoke flows with revisions, and atomic self/gift/guest bookings (max5). No imported customer records or real enrollments were changed.

Consumer email layer is installed. Three templates are stored in local email-sender under template_paleologu-com_: course-enrollment-organizer, course-enrollment-attendee, course-gift-recipient. Seeding preserves existing templates. HTML substitution escapes user data and rejects missing placeholders. Delivery documents have deterministic IDs; retries cannot overwrite an existing delivery.

Emails are disabled in the test app. Enable with NUXT_COURSES_EMAIL_ENABLED=true in cf_env_paleologu-com and restart when ready to use the existing sender; this is not enabled by this task. No real emails were sent. The notifier retries compact pending-offering IDs every30 seconds in bounded batches. Organizer account email is read server-side; guest/gift confirmations use explicitly provided recipient emails after activation. Gifts remain owned/managed by the organizer account (no recipient account claiming implemented).

Admin email template pages use the existing email layer API /api/email-templates with its admin guard. Protect that prefix alongside /api/admin/** in the separate admin-domain proxy configuration.

Validation: real CouchDB isolated database tests cover cursor pages (20+20+5), no duplicate rows, cross-course isolation, count agreement, safe projections, capacity CAS and stale revisions. Unit/UI coverage includes atomic group rollback, idempotency, gift validation, email escaping/deduplication and admin add/edit payloads. Production consumer build passes. No browser automation was requested; interactive visual review remains manual.
