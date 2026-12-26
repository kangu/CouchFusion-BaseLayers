import { defineEventHandler } from "#database/http";
import { readConflictRequest, withConflictErrors } from "#database/server/utils/datasync-conflicts";
import { buildConflictSnapshot, type ConflictDocSnapshot } from "#database/utils/conflict-resolution";

/**
 * POST /api/datasync/conflicts/doc
 * Body: { side, dbName, docId, host?, username?, password? }
 *
 * Read-only. One conflicted document: the winner (with `_conflicts`, `_deleted_conflicts`,
 * `_revisions`) and the body of every other leaf (one `open_revs` request). `snapshot` is null
 * when the document no longer exists; `snapshot.conflicts` is empty when it is not conflicted
 * any more.
 */
export default defineEventHandler(async (event): Promise<{ snapshot: ConflictDocSnapshot | null }> => {
    const request = await readConflictRequest(event, { needsDoc: true });
    const read = await withConflictErrors(request.side, () => request.couch.readConflictDoc(request.dbName, request.docId));
    if (!read) return { snapshot: null };
    return {
        snapshot: buildConflictSnapshot({ dbName: request.dbName, side: request.side, current: read.current, leaves: read.leaves }),
    };
});
