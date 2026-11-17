# Global attendee directory

Added top-level Attendees sidebar section and /admin/attendees with search, course/edition/status/participation filters, six sort modes, page-size/prev-next/numbered controls, saved criteria, and links to edition-filtered course management.

Backend reads two bounded CouchDB projections. It filters/sorts before pagination; no full offering/account reads or N+1 lookups. Explicit10,000-row snapshot ceiling, documented in README. This is not a dedicated full-text search service.

Seeded exactly5 accounts (Ana, Bogdan, Carmen, Dan, Elena Demo) and5 enrollments in2 draft test editions, across2 existing courses. Three active, one requested, one held; self/gift/guest examples. Accounts have no elevated roles, random discarded passwords and example.invalid addresses. No real notifications are queued; fixture flags survive offering edits and suppress pending notification indexing/delivery. Running the seed twice created0 additional records on the second run.

Verification:62 tests pass in13 files, including real CouchDB pagination/projection checks and mounted directory filter/persistence tests. Local directory read returned exactly5 demo attendees and no pending demo notifications. Production build validated. Browser visual review not performed.
