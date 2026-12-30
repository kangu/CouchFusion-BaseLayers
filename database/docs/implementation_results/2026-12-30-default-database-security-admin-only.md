# Default database security restricted to CouchDB server admins

**Date:** 2026-12-30

## Root cause

`getDefaultDatabaseSecurity()` returned `members: { names: [], roles: [] }` with a comment claiming “Open read/write for all authenticated users.” In CouchDB, an empty `members` object disables membership checks entirely — including anonymous, unauthenticated requests — rather than restricting access to signed-in users.

On CouchDB instances where the HTTP listener is reachable (or via local processes, SSRF, or browser DNS rebinding), newly created databases initialized through `initializeDatabase` were therefore readable and writable without credentials. Pre-existing databases were observed with anonymous `GET` and `PUT` succeeding on content and login-token databases.

## Change

- `database/utils/couchdb.ts`:
  - `getDefaultDatabaseSecurity()` now returns `members.roles: ["_admin"]` (and `admins.roles: ["_admin"]`, `names: []` unchanged), so only CouchDB server admins can read, write, or administer newly created databases. Returned objects are fresh per call.
  - Corrected the security comment and documented that `initializeDatabase` applies default security only when creating a database; existing databases keep their current `_security` object (operators’ custom settings are not overwritten).
- `database/agents.md`: documented the CouchDB empty-members semantics and the existing-database behavior.

## Operational follow-up (not automatic)

Code deployment fixes **newly created** databases only. Existing databases with open `_security` must be locked down explicitly (or audited and tightened by an operator after confirming non-admin clients do not depend on direct CouchDB access):

- Set `members.roles: ["_admin"]` (or explicit application DB roles that have been tested with least-privilege credentials) on affected databases.
- Keep CouchDB bound to loopback and unreachable from untrusted networks/containers.

## Verification

- New tests in `database/utils/couchdb-security.spec.ts` (written red-first against unfixed code):
  - default security object shape and per-call independence;
  - `initializeDatabase` sends the admin-only `_security` JSON body over HTTP before provisioning design documents;
  - real CouchDB integration test: a database created via `initializeDatabase` rejects anonymous reads/writes with HTTP 401 and non-admin CouchDB user reads with 401/403, while admin writes succeed (all test resources cleaned up).
- All tests executed against a disposable rootless Podman CouchDB 3.5.4 container bound to a random loopback port — never against the shared local CouchDB:
  - `database` suite: 18 files, 228/228 tests passed.
  - Full shared-layer Vitest run compared to pre-change baseline on the same container: **zero new failures** (remaining 8 failed tests are pre-existing environment/unrelated failures in `analytics/admin/composables/useAnalyticsState` and `core` tests; pre-existing missing-package suites also present at baseline).
- Consuming app (`apps/mindarchy`): `bun run test` (18/18) and `bun run typecheck` (`public`, `admin`, `dev`) all passed.
