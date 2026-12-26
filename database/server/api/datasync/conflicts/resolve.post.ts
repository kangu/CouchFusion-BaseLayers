import { createError, defineEventHandler } from "#database/http";
import { readConflictRequest, withConflictErrors } from "#database/server/utils/datasync-conflicts";
import { readResolutionPlan, type ResolutionResult } from "#database/utils/conflict-resolution";

/**
 * POST /api/datasync/conflicts/resolve
 * Body: { side, dbName, docId, plan: ResolutionPlan, host?, username?, password? }
 *
 * Resolves one document (see `utils/conflict-couch.ts` for the exact calls):
 * re-checks that the live leaves are still `plan.expectedLeaves`, PUTs `plan.write.body` on
 * `plan.baseRev` (keeping the base attachments), DELETEs every `plan.discard` leaf, then reads
 * the document again. Document-level outcomes (resolved, partial, stale, write-conflict,
 * failed) come back in a 200 with `status`; only bad input and unreachable servers are errors.
 */
export default defineEventHandler(async (event): Promise<ResolutionResult> => {
    const request = await readConflictRequest(event, { needsDoc: true });
    const plan = readResolutionPlan(request.body.plan, request.docId);
    if (!plan) {
        throw createError({
            statusCode: 400,
            statusMessage: "The resolution plan is not valid (base revision, leaves and revisions to discard must agree).",
        });
    }
    return withConflictErrors(request.side, () => request.couch.resolve(request.dbName, plan));
});
