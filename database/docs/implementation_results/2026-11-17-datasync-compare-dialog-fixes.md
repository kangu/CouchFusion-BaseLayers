# Datasync: document comparison dialog fixes (2026-11-17)

## Bugs
1. **Status filter showed too few rows.** `compare-docs` sorted and paginated (50/page) first, and the
   page then hid rows client-side by status. With "Local only: 32" checked, page 1 (50 docs sorted by id)
   held a single local-only doc.
2. **Bottom of the dialog unreachable.** The table wrapper was `h-full` inside an `overflow-hidden`
   column that also held the toolbar and pager, so the table was taller than the space left and the
   bottom (last rows, pager) was clipped.

## Fix
- `server/api/datasync/compare-docs.post.ts`: new optional `statuses` array. Order is now
  search -> counts -> status filter -> paginate. `counts` still cover every status for the current
  search, so the checkbox numbers stay stable; `total`/`totalPages` reflect the filtered list.
  Empty/missing `statuses` means all.
- `pages/admin/datasync.vue`: sends `statuses`; refetches (page reset to 1) when the checkboxes
  change; the client-side filter is gone. Stale responses are ignored (request counter) so quick
  search/filter/page changes cannot show an older result.
- Layout: the dialog column is `flex flex-col min-h-0`, the table wrapper is `flex-1 min-h-0 overflow-auto`,
  the pager is `shrink-0`; dialog uses `h-dvh` and `overflow-hidden`. The table scrolls on its own and
  the pager stays visible.

## Checked
Page and route compile on the running dev server. The admin API needs a session and the remote
credentials, so the dialog itself was not driven end to end.
