import { defineEventHandler } from "#database/http";
import { readConflictRequest, withConflictErrors } from "#database/server/utils/datasync-conflicts";
import type { ConflictListResponse } from "#database/utils/conflict-resolution";

/**
 * POST /api/datasync/conflicts/list
 * Body: { side: "local" | "remote", dbName, host?, username?, password? } (login only for "remote").
 *
 * Read-only. Lists the documents of `dbName` that have live conflicts (`_conflicts`) on one
 * side: `_changes?style=all_docs` finds docs with several leaves (ids and revisions only),
 * `_all_docs?include_docs=true&conflicts=true` confirms them in batches.
 */
export default defineEventHandler(async (event): Promise<ConflictListResponse> => {
    const request = await readConflictRequest(event);
    const result = await withConflictErrors(request.side, () => request.couch.listConflicts(request.dbName));
    return {
        dbName: request.dbName,
        side: request.side,
        scannedAt: new Date().toISOString(),
        ...result,
    };
});
