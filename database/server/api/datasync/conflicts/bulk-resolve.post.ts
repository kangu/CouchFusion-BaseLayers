import { createError, defineEventHandler } from "#database/http";
import { readConflictRequest, withConflictErrors } from "#database/server/utils/datasync-conflicts";
import {
    isValidDocId,
    isValidRev,
    readRevList,
    type BulkItemResult,
    type BulkKeepWinnerItem,
} from "#database/utils/conflict-resolution";

/** Docs per request; the page sends larger lists in chunks and shows progress. */
const MAX_ITEMS = 100;

/**
 * POST /api/datasync/conflicts/bulk-resolve
 * Body: { side, dbName, items: [{ id, winnerRev, discardRevs }], host?, username?, password? }
 *
 * Bulk "keep the current winner, discard the others". A doc whose winner is no longer
 * `winnerRev` is left untouched ("stale"). The listed revisions get deletion revisions via
 * `_bulk_docs` (at most one entry per doc per request), then the docs are read again.
 */
export default defineEventHandler(async (event): Promise<{ results: BulkItemResult[] }> => {
    const request = await readConflictRequest(event);
    const rawItems = request.body.items;
    if (!Array.isArray(rawItems) || !rawItems.length || rawItems.length > MAX_ITEMS) {
        throw createError({ statusCode: 400, statusMessage: `Send between 1 and ${MAX_ITEMS} documents.` });
    }
    const seen = new Set<string>();
    const items: BulkKeepWinnerItem[] = [];
    for (const raw of rawItems) {
        const item = raw as { id?: unknown; winnerRev?: unknown; discardRevs?: unknown };
        const discardRevs = readRevList(item?.discardRevs, { max: 50, allowEmpty: false });
        if (!isValidDocId(item?.id) || !isValidRev(item?.winnerRev) || !discardRevs || discardRevs.includes(item.winnerRev) || seen.has(item.id)) {
            throw createError({ statusCode: 400, statusMessage: "Each item needs a unique document id, its winning revision and the revisions to discard." });
        }
        seen.add(item.id);
        items.push({ id: item.id, winnerRev: item.winnerRev, discardRevs });
    }
    const results = await withConflictErrors(request.side, () => request.couch.bulkKeepWinner(request.dbName, items));
    return { results };
});
