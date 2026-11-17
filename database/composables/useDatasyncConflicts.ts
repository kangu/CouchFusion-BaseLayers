import { ref } from "vue";
import type { ConflictApi } from "#database/utils/conflict-api";
import { readConflictApiError } from "#database/utils/conflict-api";
import type { ConflictListResponse, ConflictSide } from "#database/utils/conflict-resolution";

export interface ConflictScanState {
    status: "scanning" | "ready" | "error" | "skipped";
    response: ConflictListResponse | null;
    error: string | null;
}

/** Databases with more documents than this (on one side) are scanned only on request. */
export const CONFLICT_AUTO_SCAN_LIMIT = 25_000;
const SCAN_CONCURRENCY = 2;

/**
 * Conflict counts per database and side for the datasync page: scans in the background with
 * a small concurrency limit, keeps the lists for the resolver, and applies optimistic changes
 * (resolved docs leave the list at once). `reset()` drops everything on a new connection.
 */
export const useDatasyncConflicts = (api: ConflictApi) => {
    // local data
    const scans = ref<Record<string, ConflictScanState>>({});
    let generation = 0;
    const waiting: Array<() => Promise<void>> = [];
    let running = 0;

    // local page api
    const scanKey = (dbName: string, side: ConflictSide) => `${dbName}:${side}`;

    const pump = () => {
        while (running < SCAN_CONCURRENCY && waiting.length) {
            const job = waiting.shift()!;
            running += 1;
            void job().finally(() => {
                running -= 1;
                pump();
            });
        }
    };

    /** Scans one database side now (queued behind at most two running scans). */
    const scan = (dbName: string, side: ConflictSide): Promise<void> => {
        const key = scanKey(dbName, side);
        const previous = scans.value[key];
        scans.value[key] = { status: "scanning", response: previous?.response ?? null, error: null };
        const myGeneration = generation;
        return new Promise((resolve) => {
            waiting.push(async () => {
                try {
                    const response = await api.list(dbName, side);
                    if (myGeneration === generation) scans.value[key] = { status: "ready", response, error: null };
                } catch (error) {
                    if (myGeneration === generation) {
                        scans.value[key] = { status: "error", response: previous?.response ?? null, error: readConflictApiError(error, "Could not check for conflicts.") };
                    }
                } finally {
                    resolve();
                }
            });
            pump();
        });
    };

    /** Background scan after the table loads; big databases wait for a click. */
    const scanAll = (targets: Array<{ dbName: string; side: ConflictSide; docCount: number | null }>) => {
        for (const target of targets) {
            if ((target.docCount ?? 0) > CONFLICT_AUTO_SCAN_LIMIT) {
                scans.value[scanKey(target.dbName, target.side)] = { status: "skipped", response: null, error: null };
            } else {
                void scan(target.dbName, target.side);
            }
        }
    };

    const get = (dbName: string, side: ConflictSide): ConflictScanState | null => scans.value[scanKey(dbName, side)] ?? null;

    /** Count to show, or null while unknown. */
    const count = (dbName: string, side: ConflictSide): number | null => {
        const state = get(dbName, side);
        return state?.response?.exists ? state.response.total : state?.response ? 0 : null;
    };

    /** Optimistic: resolved docs leave the list right away. */
    const removeItems = (dbName: string, side: ConflictSide, ids: readonly string[]) => {
        const state = get(dbName, side);
        if (!state?.response) return;
        const drop = new Set(ids);
        const items = state.response.items.filter((item) => !drop.has(item.id));
        const removed = state.response.items.length - items.length;
        scans.value[scanKey(dbName, side)] = {
            ...state,
            response: { ...state.response, items, total: Math.max(0, state.response.total - removed) },
        };
    };

    const reset = () => {
        generation += 1;
        waiting.length = 0;
        scans.value = {};
    };

    return { scans, scan, scanAll, get, count, removeItems, reset, scanKey };
};

export type DatasyncConflicts = ReturnType<typeof useDatasyncConflicts>;
