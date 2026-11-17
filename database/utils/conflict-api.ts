/**
 * Client for `/api/datasync/conflicts/*`, used by the datasync page and the conflict resolver.
 * The fetcher (normally `$fetch`) and the connection login are injected, so the resolver
 * components never read credentials themselves.
 */
import type {
    BulkItemResult,
    BulkKeepWinnerItem,
    ConflictDocSnapshot,
    ConflictListResponse,
    ConflictSide,
    ResolutionPlan,
    ResolutionResult,
    RestoreBranch,
} from "./conflict-resolution";

export interface ConflictApiLogin {
    host: string;
    username: string;
    password: string;
}

export type ConflictFetcher = <T>(url: string, options: { method: "POST"; body: Record<string, unknown> }) => Promise<T>;

export interface RestoreResponse {
    results: Array<{ originalRev: string; ok: boolean; rev?: string; usedBackup?: boolean; status?: number; reason?: string }>;
    winnerRev: string | null;
    conflicts: string[];
}

/** Builds the API; `getLogin` is read on every call (the connection can change). */
export const createConflictApi = (getLogin: () => ConflictApiLogin, fetcher: ConflictFetcher) => {
    const post = <T>(path: string, side: ConflictSide, dbName: string, extra: Record<string, unknown> = {}) =>
        fetcher<T>(`/api/datasync/conflicts/${path}`, {
            method: "POST",
            body: { ...(side === "remote" ? getLogin() : {}), side, dbName, ...extra },
        });

    return {
        list: (dbName: string, side: ConflictSide) => post<ConflictListResponse>("list", side, dbName),
        doc: (dbName: string, side: ConflictSide, docId: string) => post<{ snapshot: ConflictDocSnapshot | null }>("doc", side, dbName, { docId }),
        resolve: (dbName: string, side: ConflictSide, plan: ResolutionPlan) =>
            post<ResolutionResult>("resolve", side, dbName, { docId: plan.docId, plan }),
        bulkResolve: (dbName: string, side: ConflictSide, items: BulkKeepWinnerItem[]) =>
            post<{ results: BulkItemResult[] }>("bulk-resolve", side, dbName, { items }),
        revisions: (dbName: string, side: ConflictSide, items: Array<{ id: string; revs: string[] }>) =>
            post<{ revisions: Array<{ id: string; rev: string; doc: Record<string, unknown> | null }> }>("revisions", side, dbName, { items }),
        restore: (dbName: string, side: ConflictSide, docId: string, branches: RestoreBranch[]) =>
            post<RestoreResponse>("restore", side, dbName, { docId, branches }),
    };
};

export type ConflictApi = ReturnType<typeof createConflictApi>;

/** The server's readable message from a failed request. */
export const readConflictApiError = (error: unknown, fallback = "The request failed."): string => {
    const data = (error as { data?: { statusMessage?: string; message?: string } })?.data;
    const status = (error as { statusCode?: number })?.statusCode;
    if (status === 404 && !data?.statusMessage) return "Not found. Your admin session may have expired; reload the page.";
    return data?.statusMessage || data?.message || (error instanceof Error ? error.message : fallback);
};

/** Saves a JSON value as a file in the browser. */
export const downloadJsonFile = (fileName: string, value: unknown): void => {
    const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};
