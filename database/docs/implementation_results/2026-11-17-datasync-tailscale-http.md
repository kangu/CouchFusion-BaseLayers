# Datasync: allow http:// for Tailscale addresses (2026-11-17)

## Problem
The datasync wizard only accepted `https://` remotes. A CouchDB on a tailnet host
(`http://hydra1.tailb7471b.ts.net:5984`) is reachable in the browser over plain http,
but entering it (or the bare host, which defaults to https on port 443) failed with
"the address could not be reached" (TLS internal error: no `tailscale serve` listener on 443).

## Change
- New shared helper `utils/remote-host.ts` (`normalizeRemoteHost`, `isTailscaleHost`, `REMOTE_HOST_ERROR`).
  - `https://` is accepted for any host; a bare `host` means `https://host`.
  - `http://` is accepted only for `*.ts.net` names and tailnet IPs (100.64.0.0/10), where WireGuard already encrypts the traffic.
  - Anything else (other http hosts, other protocols, unparseable input) is rejected with a 400.
- The six datasync routes (`remote-dbs`, `compare-docs`, `replicate`, `db-info/[db_name]`, `doc/sync-down`, `doc/sync-up`) now use the helper instead of six private copies of `normalizeHost`.
- `pages/admin/datasync.vue` validates with the same helper; hint text updated.
- Tests: `utils/remote-host.spec.ts` (run from `layers/`: `node node_modules/vitest/vitest.mjs run database/utils/remote-host.spec.ts`).

## Not changed
`layers/core/src/features/datasync` has its own older copy of these routes; it is not used by radustanciu and was left alone.
