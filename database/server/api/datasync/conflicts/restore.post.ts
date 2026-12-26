import { createError, defineEventHandler } from "#database/http";
import { readConflictRequest, withConflictErrors } from "#database/server/utils/datasync-conflicts";
import { readRestoreBranches } from "#database/utils/conflict-resolution";

/**
 * POST /api/datasync/conflicts/restore
 * Body: { side, dbName, docId, branches: [{ originalRev, tombstoneRev, fallbackBody? }], host?, username?, password? }
 *
 * Undo of a resolution: each discarded branch gets its old body back as a new revision on top
 * of its deletion revision, so it is a live conflict again (the merged revision stays). The old
 * revision is read with its attachments while CouchDB still has it; after compaction the
 * backup body (`fallbackBody`) is used without attachments.
 */
export default defineEventHandler(async (event) => {
    const request = await readConflictRequest(event, { needsDoc: true });
    const branches = readRestoreBranches(request.body.branches);
    if (!branches) {
        throw createError({ statusCode: 400, statusMessage: "Send the discarded revisions and their deletion revisions to restore." });
    }
    return withConflictErrors(request.side, () => request.couch.restoreBranches(request.dbName, request.docId, branches));
});
