import { createError, defineEventHandler } from "#database/http";
import { readConflictRequest, withConflictErrors } from "#database/server/utils/datasync-conflicts";
import { isValidDocId, readRevList } from "#database/utils/conflict-resolution";

const MAX_ITEMS = 100;
const MAX_REVS = 1000;

/**
 * POST /api/datasync/conflicts/revisions
 * Body: { side, dbName, items: [{ id, revs }], host?, username?, password? }
 *
 * Read-only. Full JSON of the given revisions (`_bulk_get?revs=true`), used to build the
 * backup offered before a bulk discard. Unreadable revisions come back with `doc: null`.
 */
export default defineEventHandler(async (event) => {
    const request = await readConflictRequest(event);
    const rawItems = request.body.items;
    if (!Array.isArray(rawItems) || !rawItems.length || rawItems.length > MAX_ITEMS) {
        throw createError({ statusCode: 400, statusMessage: `Send between 1 and ${MAX_ITEMS} documents.` });
    }
    const items: Array<{ id: string; revs: string[] }> = [];
    for (const raw of rawItems) {
        const item = raw as { id?: unknown; revs?: unknown };
        const revs = readRevList(item?.revs, { max: 100, allowEmpty: false });
        if (!isValidDocId(item?.id) || !revs) {
            throw createError({ statusCode: 400, statusMessage: "Each item needs a document id and a list of revisions." });
        }
        items.push({ id: item.id, revs });
    }
    if (items.reduce((sum, item) => sum + item.revs.length, 0) > MAX_REVS) {
        throw createError({ statusCode: 400, statusMessage: `At most ${MAX_REVS} revisions per request.` });
    }
    const revisions = await withConflictErrors(request.side, () => request.couch.fetchRevisions(request.dbName, items));
    return { revisions };
});
