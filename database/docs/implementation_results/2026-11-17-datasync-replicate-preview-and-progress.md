# Datasync: replication preflight + live "satellite link" console (2026-11-17)

## What and why
"Replicate down" / "Replicate up" used to start a `_replicator` job straight away and show a
one-line label. Now the buttons open a mission-control dialog (`ReplicationConsole`):

1. **Preflight** — a read-only analysis of what the one-way replication would do on the target
   (new / updated / deleted / conflicting docs, docs only on the target), plus issues ranked
   blocker / warning / info and one verdict ("Safe to replicate", "Review N conflicts",
   "Already in sync", "Blocked"). Nothing starts until the user confirms; blockers disable the
   confirm button. "Show affected documents" lists ids (max 200 per list, "and N more"),
   conflicts with both revisions and the predicted winner.
2. **Live view** — after confirming, the same dialog shows the running job: stage stepper
   (Preparing → Transferring → Finalizing → Complete), hero percentage, tweened counters (written,
   read, pending changes, write failures), throughput (docs/s), ETA, elapsed, checkpoint seq and
   an activity log derived from successive polls. Stalled (no movement for 45 s), failed (real
   CouchDB error text, "Run checks again") and complete (docs written, duration, failures) states.
   Closing the dialog never stops the job; the row keeps its status and gets a "Live view ↓/↑"
   chip to reopen it.

The visual: a dark satellite-network scene (SVG + CSS + one rAF loop). Remote planet left, local
planet right, a relay satellite between them; packets travel remote → satellite → local (down) or
the reverse (up), with density scaling with throughput. A lower orbit arc fills with progress.
Radar sweep + handshake pings while the preflight runs, amber/red interference flares for
foreseen conflicts, broken red link when blocked, flickering beam on failure, green link on
success. `prefers-reduced-motion` gives a still frame with direction chevrons. The dialog is
always dark (own `--mc-*` tokens) and full-screen below 640 px.

## Files
- `server/api/datasync/replicate-preview.post.ts` — new, admin-guarded, read-only preflight route.
- `utils/replication-preview.ts` (+ `.spec.ts`) — pure analysis: changes-feed parsing, `_revs_diff`
  helpers, classification, conflict-winner prediction, issues + verdict, readable fetch errors,
  `ReplicationPreviewResponse` type.
- `utils/replication-progress.ts` (+ `.spec.ts`) — pure live telemetry: `createTelemetry`,
  `advanceTelemetry` (stage, monotonic counters, smoothed rate, activity log, ignores the previous
  run's result), `buildLiveView` (progress, ETA, stalled), formatters, `packetDensity`.
- `components/datasync/ReplicationConsole.vue` — the `<dialog>` (showModal, Esc/backdrop → close,
  scroll lock, `aria-live` announcements at stage changes and every 25 %).
- `components/datasync/SatelliteLink.vue` — the scene (props only).
- `components/datasync/PreflightReport.vue`, `LiveTelemetry.vue`, `TweenNumber.vue`.
- `server/api/datasync/replication-status/[db_name].get.ts` — additive: `stats` (camelCase counters
  from `_active_tasks` → `_scheduler/docs` → `_replication_stats`), `startTime`, `lastUpdated`,
  `errorCount`; `state` now prefers the scheduler state; `failed` jobs report `error`
  (previously only `_replication_state === "error"` did); `crashing` jobs report the scheduler
  error as `warning`.
- `server/api/datasync/replicate.post.ts` — additive: returns `requestedAt`.
- `pages/admin/datasync.vue` — buttons open the console; preflight/confirm/close handlers;
  telemetry map fed from the existing polling (now every 2.5 s); polling stops on a failed job;
  row label shows the live percentage; "Live view" chips; console closed and telemetry cleared on
  reconnect / change connection / forget login. Compare dialog untouched.

Components are imported explicitly via `#database/components/datasync/...` (the layer has no
`app/` dir, so `components/` is also auto-registered, e.g. `<DatasyncReplicationConsole>`).

## Preview API
`POST /api/datasync/replicate-preview` (admin session required; 404 without one)

Request: `{ host, username, password, dbName, direction: "down" | "up" }` — host rules from
`utils/remote-host.ts` (https, or http for Tailscale). Bad input → 400.

Response (200, also when a server is unreachable — that is a blocker, not an HTTP error):
```ts
{
  dbName, direction, analyzedAt, durationMs,
  complete: boolean,                 // false when the analysis stopped early
  source: { role, side: "remote"|"local", label, exists, docCount, deletedCount, sizeBytes, updateSeq },
  target: { ...same },
  verdict: { level: "safe"|"in-sync"|"review"|"blocked", title, detail },
  issues: [{ code, level: "blocker"|"warning"|"info", title, detail? }],   // blockers first
  counts: { newDocs, updated, deleted, conflicts, identical, targetAhead, targetOnly, tombstones,
            existingTargetConflicts, sourceConflicts, designDocs, totalToWrite, expectedWrites },
  docs: { newDocs, updated, deleted, existingConflicts, designDocs: { total, ids[≤200] },
          conflicts: { total, items: [{ id, sourceRev, targetRev, winner: "source"|"target" }] } }
}
```

How it works (CouchDB 3.x, no doc bodies except design docs and ≤300 multi-leaf docs per side):
1. `GET /{db}` on both sides (existence + proves both logins), `_scheduler/docs/_replicator/datasync-{dir}-{db}`
   for both directions, and the legacy `_replicator/datasync-{db}` doc.
2. `GET /{db}/_changes?style=all_docs` on both sides → every id with all leaf revisions (winner first).
3. For ids on both sides with different leaves: `POST _revs_diff` both ways, batches of 500, 4 in flight.
   Target knows all source revs → unchanged/target ahead; source knows all target revs → clean update
   (or deletion); neither → conflict (both live) with the winner predicted by CouchDB's rule
   (live > deleted, higher generation, larger hash).
4. Multi-leaf live docs are confirmed with `_all_docs?include_docs&conflicts=true` (capped 300).
5. Target design docs → `validate_doc_update` detection.
Timeouts: 30 s per request, 75 s overall; network/TLS/auth errors become readable blockers.

### Rules
- **Blockers**: remote/local unreachable, timeout, refused login (401/403), other HTTP error, missing
  local config; source database missing; system DBs (`_replicator`, `_global_changes`, any `_*` except
  `_users`); the same-direction job is `initializing`/`running`/`pending`/`crashing`.
- **Warnings**: conflicts; deletions that propagate; up-direction with anything to write
  ("Pushing N documents to the remote"); design docs that change; target `validate_doc_update`
  (when something is written); ≥10,000 docs to write; opposite-direction job running; `_users`;
  target DB will be created on the remote (up).
- **Info**: target DB will be created locally (down, admins-only until `_security` is set); existing
  conflicts on the target; source conflicts; docs only on the target (untouched); target ahead;
  previous run failed (with reason); legacy job doc present; partial analysis.
- **Verdict**: any blocker → Blocked; else conflicts → "Review N conflicts"; else nothing to write →
  "Already in sync"; else warnings → "Review N warnings"; else "Safe to replicate".

## How to test
- Unit tests (from `layers/`):
  `node node_modules/vitest/vitest.mjs run database/utils/replication-preview.spec.ts database/utils/replication-progress.spec.ts`
- The analysis was also run read-only against two local CouchDB 3.5.2 databases
  (`replication-test` → `replication-2`, ~1.5k docs each: 62 new, 667 updated, 7 deletions,
  30 conflicts, validator detected) in ~130 ms.
- Manual: log in as admin, open `/admin/datasync`, connect, click "Replicate down" on a small DB,
  read the preflight, confirm, watch the live view, close it mid-run and reopen it from the row chip.

## Not verified
- End-to-end against a real remote with an admin session (no credentials available during the
  work): the confirm → live flow on the real page, and the exact `_scheduler`/`_active_tasks`
  counters during a running job, were only exercised through mock states and the pure reducers.
