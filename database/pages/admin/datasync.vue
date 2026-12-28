<script setup lang="ts">
import { useLocalStorage } from "@vueuse/core";
import { normalizeRemoteHost } from "#database/utils/remote-host";
import ConflictResolver from "#database/components/datasync/ConflictResolver.vue";
import ReplicationConsole from "#database/components/datasync/ReplicationConsole.vue";
import type { ReplicationPreviewResponse } from "#database/utils/replication-preview";
import {
    advanceTelemetry,
    buildLiveView,
    createTelemetry,
    type ReplicationStats,
    type ReplicationTelemetry,
} from "#database/utils/replication-progress";

interface RemoteDbsResponse {
    databases: string[];
    remoteDatabases?: string[];
    localDatabases?: string[];
}

interface RemoteDbInfoResponse {
    instance_start_time?: string;
    db_name?: string;
    update_seq?: string;
    sizes?: {
        file?: number;
        external?: number;
        active?: number;
    };
    doc_count?: number;
}

interface DbInfoPayload {
    remote: RemoteDbInfoResponse | null;
    local: RemoteDbInfoResponse | null;
}

interface DbInfoState {
    isLoading: boolean;
    error: string | null;
    info: DbInfoPayload | null;
}

interface ReplicationStatus {
    direction?: "down" | "up";
    state?: string;
    error?: string | null;
    warning?: string | null;
    task?: {
        progress?: number;
        changes_done?: number;
        total_changes?: number;
    } | null;
    /** Live counters (scheduler / active task), added for the replication console. */
    stats?: ReplicationStats | null;
    startTime?: string | null;
}

type ReplicationDirection = "down" | "up";

type CompareStatus =
    | "local-only"
    | "remote-only"
    | "both-same-rev"
    | "both-different-rev";

interface CompareDocsEntry {
    id: string;
    localRev: string | null;
    remoteRev: string | null;
    status: CompareStatus;
}

interface CompareDocsResponse {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    counts: Record<string, number>;
    entries: CompareDocsEntry[];
}

interface SyncDocResponse {
    status: string;
}

/**
 * Admin data sync page for database tooling.
 */
definePageMeta({
    middleware: ["admin-auth"],
});

// == props ==

// == composables ==
type AdminLayout = Extract<Parameters<typeof setPageLayout>[0], string>;
const appConfig = useAppConfig() as {
    adminWorkspace?: { layout?: AdminLayout };
    uiNavigation?: { adminLayout?: AdminLayout };
};
const resolvedAdminLayout =
    appConfig.adminWorkspace?.layout ||
    appConfig.uiNavigation?.adminLayout ||
    "admin-workspace";
setPageLayout(resolvedAdminLayout);
useHead({ title: "Data Sync" });

// Saved in this browser only after a connection worked, never while typing. The password is
// deliberately not persisted (an older version stored it under database-datasync-password and
// that key is cleared on mount).
const savedHost = useLocalStorage("database-datasync-host", "");
const savedUsername = useLocalStorage("database-datasync-username", "");
const savedVerified = useLocalStorage("database-datasync-verified", "");

// What the form holds while it is being filled in.
const form = reactive({ host: "", username: "", password: "" });
const formErrors = ref<Record<string, string>>({});
const showPassword = ref(false);

// The login of the current connection: every request below uses these.
const host = ref("");
const username = ref("");
const password = ref("");

type ConnectionState = "idle" | "connecting" | "connected" | "failed";
const connection = ref<ConnectionState>("idle");

// == local data ==
const databases = ref<string[]>([]);
const remoteDatabases = ref<string[]>([]);
const localDatabases = ref<string[]>([]);
const errorMessage = ref<string | null>(null);
const isLoading = ref(false);
const lastFetchedAt = ref<string | null>(null);
const isClient = ref(false);
const dbInfoMap = ref<Record<string, DbInfoState>>({});
const isDetailsLoading = ref(false);

const replicationStatusMap = ref<Record<string, ReplicationStatus>>({});
const replicationLoadingMap = ref<Record<string, boolean>>({});
const replicationPollers = ref<Record<string, ReturnType<typeof setInterval>>>(
    {},
);

const conflictDocId = ref<string | null>(null);
const conflictDatabase = ref<string | null>(null);
const compareDialogOpen = ref(false);
const compareDbName = ref<string | null>(null);
const compareSearch = ref("");
const comparePage = ref(1);
const comparePageSize = ref(50);
const compareResult = ref<CompareDocsResponse | null>(null);
const compareLoading = ref(false);
const compareError = ref<string | null>(null);
const compareDialogRef = ref<HTMLDialogElement | null>(null);
const comparePreviousOverflow = ref<string | null>(null);
const compareStatusFilters = ref<CompareStatus[]>([
    "local-only",
    "remote-only",
    "both-same-rev",
    "both-different-rev",
]);
// Replication console: preflight + live view of one database/direction at a time.
const replicationConsole = reactive({
    open: false,
    dbName: "",
    direction: "down" as ReplicationDirection,
    mode: "preflight" as "preflight" | "live",
    previewLoading: false,
    previewError: null as string | null,
    preview: null as ReplicationPreviewResponse | null,
    starting: false,
    startError: null as string | null,
});
/** Live telemetry per "db:direction", kept after the console closes so it can be reopened. */
const telemetryMap = ref<Record<string, ReplicationTelemetry>>({});
const syncStatusMap = ref<
    Record<string, { status?: string; error?: string | null }>
>({});
const syncLoadingMap = ref<Record<string, boolean>>({});

// == computed ==
const trimmedHost = computed(() => host.value.trim());
/** Requests to the remote server only run on a working connection. */
const isReady = computed(() => isClient.value && connection.value === "connected");
const isConnecting = computed(() => connection.value === "connecting");
const isRefreshing = computed(() => connection.value === "connected" && isLoading.value);
const hasSavedLogin = computed(() => isClient.value && savedVerified.value === "1" && Boolean(savedHost.value));
/** "db.example.com" for https://db.example.com/ */
const hostLabel = computed(() => {
    try {
        return new URL(trimmedHost.value).host;
    } catch {
        return trimmedHost.value;
    }
});
const checkedAt = computed(() =>
    lastFetchedAt.value
        ? new Date(lastFetchedAt.value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : "",
);
const sortedDatabases = computed(() => [...databases.value].sort());
// The server already filters by status before paginating.
const compareEntries = computed(() => compareResult.value?.entries ?? []);

// == lifecycle ==
onMounted(() => {
    isClient.value = true;
    // Never keep a CouchDB password in browser storage; drop any legacy saved value.
    try {
        window.localStorage.removeItem("database-datasync-password");
    } catch {
        // Storage can be unavailable in private modes; nothing to clean up then.
    }
    // Pre-fill the host and username; the password is always entered for a new connection.
    form.host = savedHost.value;
    form.username = savedUsername.value;
});

onUnmounted(() => {
    for (const poller of Object.values(replicationPollers.value)) {
        clearInterval(poller);
    }
    replicationPollers.value = {};
});

// == watchers ==
// A field's message goes away as soon as it is edited (sync: right at the edit, so a check that
// runs straight after an edit keeps its own messages).
watch(
    () => ({ ...form }),
    (next, previous) => {
        for (const key of Object.keys(next) as Array<keyof typeof form>) {
            if (next[key] !== previous?.[key] && formErrors.value[key]) {
                const { [key]: _removed, ...rest } = formErrors.value;
                formErrors.value = rest;
            }
        }
    },
    { flush: "sync" },
);
watch(compareSearch, () => {
    comparePage.value = 1;
    if (compareDialogOpen.value) {
        void fetchCompareDocs();
    }
});
watch(() => [...compareStatusFilters.value].sort().join(","), () => {
    comparePage.value = 1;
    if (compareDialogOpen.value) {
        void fetchCompareDocs();
    }
});

// == local page api ==
/**
 * Initialize the per-database info state map.
 */
const resetDbInfoState = (names: string[]) => {
    const nextState: Record<string, DbInfoState> = {};
    for (const name of names) {
        nextState[name] = {
            isLoading: true,
            error: null,
            info: null,
        };
    }
    dbInfoMap.value = nextState;
};

/**
 * Extract the leading numeric part from CouchDB update_seq values.
 */
const getUpdateSeqNumber = (value?: string): string | null => {
    if (!value) {
        return null;
    }

    const match = value.match(/^\d+/);
    return match ? match[0] : null;
};

/**
 * Format byte sizes into human readable units.
 */
const formatBytes = (value?: number): string => {
    if (typeof value !== "number" || Number.isNaN(value)) {
        return "-";
    }

    if (value < 1024) {
        return `${value} B`;
    }

    const units = ["KB", "MB", "GB", "TB"];
    let current = value / 1024;
    let index = 0;

    while (current >= 1024 && index < units.length - 1) {
        current /= 1024;
        index += 1;
    }

    return `${current.toFixed(current >= 10 ? 0 : 1)} ${units[index]}`;
};

/**
 * Fetch info for a single database and update its status entry.
 */
const fetchDbInfo = async (dbName: string): Promise<DbInfoState> => {
    try {
        const info = await $fetch<DbInfoPayload>(
            `/api/datasync/db-info/${encodeURIComponent(dbName)}`,
            {
                method: "POST",
                body: {
                    host: trimmedHost.value,
                    username: username.value,
                    password: password.value,
                },
            },
        );

        return {
            isLoading: false,
            error: null,
            info,
        };
    } catch (error) {
        const message =
            error instanceof Error
                ? error.message
                : "Failed to load database info.";
        return {
            isLoading: false,
            error: message,
            info: null,
        };
    }
};

const buildReplicationKey = (
    dbName: string,
    direction: ReplicationDirection,
): string => `${dbName}:${direction}`;

const fetchReplicationStatus = async (
    dbName: string,
    direction: ReplicationDirection,
) => {
    const key = buildReplicationKey(dbName, direction);

    try {
        const status = await $fetch<ReplicationStatus>(
            `/api/datasync/replication-status/${encodeURIComponent(dbName)}`,
            {
                query: {
                    direction,
                },
            },
        );
        replicationStatusMap.value[key] = status;
        const telemetry = telemetryMap.value[key];
        if (telemetry) {
            telemetryMap.value[key] = advanceTelemetry(telemetry, status, Date.now());
        }
        if (status?.state === "completed" && (!telemetry || telemetryMap.value[key]?.stage === "complete")) {
            stopReplicationPolling(dbName, direction);
            await refreshDbInfoForDb(dbName);
        } else if (status?.state === "failed" && telemetryMap.value[key]?.stage === "failed") {
            // A failed job does not recover by itself; the console offers "Run checks again".
            stopReplicationPolling(dbName, direction);
        }
    } catch (error) {
        const message =
            error instanceof Error
                ? error.message
                : "Failed to load replication status.";
        replicationStatusMap.value[key] = {
            direction,
            state: "error",
            error: message,
        };
    }
};

const startReplicationPolling = (
    dbName: string,
    direction: ReplicationDirection,
) => {
    const key = buildReplicationKey(dbName, direction);
    if (replicationPollers.value[key]) {
        return;
    }

    fetchReplicationStatus(dbName, direction);
    replicationPollers.value[key] = setInterval(() => {
        fetchReplicationStatus(dbName, direction);
    }, 2500);
};

const stopReplicationPolling = (
    dbName: string,
    direction: ReplicationDirection,
) => {
    const key = buildReplicationKey(dbName, direction);
    const poller = replicationPollers.value[key];
    if (poller) {
        clearInterval(poller);
        delete replicationPollers.value[key];
    }
};

const refreshDbInfoForDb = async (dbName: string) => {
    const nextState = await fetchDbInfo(dbName);
    dbInfoMap.value = {
        ...dbInfoMap.value,
        [dbName]: nextState,
    };
};

const isReplicationActive = (status?: ReplicationStatus | null): boolean => {
    if (!status) {
        return false;
    }

    if (status.state === "completed" || status.state === "not_found") {
        return false;
    }

    if (status.error) {
        return false;
    }

    return true;
};

const canReplicateDown = (dbName: string): boolean => {
    const dbState = dbInfoMap.value[dbName];
    if (!dbState || dbState.error || dbState.isLoading || !dbState.info) {
        return false;
    }

    return Boolean(dbState.info.remote);
};

const canReplicateUp = (dbName: string): boolean => {
    const dbState = dbInfoMap.value[dbName];
    if (!dbState || dbState.error || dbState.isLoading || !dbState.info) {
        return false;
    }

    return Boolean(dbState.info.local);
};

/** Starts the replication; only called after the console's preflight was confirmed. */
const triggerReplication = async (
    dbName: string,
    direction: ReplicationDirection,
    expectedWrites: number | null = null,
): Promise<boolean> => {
    const key = buildReplicationKey(dbName, direction);
    if (!isReady.value || replicationLoadingMap.value[key]) {
        return false;
    }

    if (direction === "down" && !canReplicateDown(dbName)) {
        return false;
    }

    if (direction === "up" && !canReplicateUp(dbName)) {
        return false;
    }

    replicationLoadingMap.value[key] = true;
    replicationStatusMap.value[key] = {
        direction,
        state: "starting",
    };

    // A fresh poller for this run (an older one may still be polling a finished job).
    stopReplicationPolling(dbName, direction);

    try {
        const started = await $fetch<{ requestedAt?: string }>("/api/datasync/replicate", {
            method: "POST",
            body: {
                host: trimmedHost.value,
                username: username.value,
                password: password.value,
                dbName,
                direction,
            },
        });

        const requestedAt = started?.requestedAt ? Date.parse(started.requestedAt) : Date.now();
        telemetryMap.value[key] = createTelemetry({
            dbName,
            direction,
            requestedAt: Number.isFinite(requestedAt) ? requestedAt : Date.now(),
            expectedWrites,
        });
        startReplicationPolling(dbName, direction);
        return true;
    } catch (error) {
        const message = readConnectionError(error) || "Failed to start replication.";
        replicationStatusMap.value[key] = {
            direction,
            state: "error",
            error: message,
        };
        replicationConsole.startError = message;
        return false;
    } finally {
        replicationLoadingMap.value[key] = false;
    }
};

let previewRequestId = 0;
/** Read-only analysis of what the replication would do (blockers, conflicts, counts). */
const runReplicationPreview = async () => {
    const requestId = ++previewRequestId;
    replicationConsole.mode = "preflight";
    replicationConsole.previewLoading = true;
    replicationConsole.previewError = null;
    replicationConsole.preview = null;
    replicationConsole.startError = null;
    try {
        const preview = await $fetch<ReplicationPreviewResponse>("/api/datasync/replicate-preview", {
            method: "POST",
            body: {
                host: trimmedHost.value,
                username: username.value,
                password: password.value,
                dbName: replicationConsole.dbName,
                direction: replicationConsole.direction,
            },
        });
        if (requestId !== previewRequestId) return;
        replicationConsole.preview = preview;
    } catch (error) {
        if (requestId !== previewRequestId) return;
        replicationConsole.previewError = readConnectionError(error);
    } finally {
        if (requestId === previewRequestId) replicationConsole.previewLoading = false;
    }
};

/**
 * Replicate down / up: opens the console. A run that is still going shows its live view;
 * otherwise the preflight runs first and nothing starts until the user confirms.
 */
const openReplicationConsole = (dbName: string, direction: ReplicationDirection) => {
    const key = buildReplicationKey(dbName, direction);
    replicationConsole.dbName = dbName;
    replicationConsole.direction = direction;
    replicationConsole.startError = null;
    replicationConsole.open = true;
    if (telemetryMap.value[key] && isReplicationActive(replicationStatusMap.value[key])) {
        replicationConsole.mode = "live";
        return;
    }
    void runReplicationPreview();
};

/** Reopens the live view of a run (from the table row). */
const openLiveView = (dbName: string, direction: ReplicationDirection) => {
    replicationConsole.dbName = dbName;
    replicationConsole.direction = direction;
    replicationConsole.mode = "live";
    replicationConsole.startError = null;
    replicationConsole.open = true;
};

const confirmReplication = async () => {
    const { dbName, direction, preview } = replicationConsole;
    if (!preview || preview.verdict.level === "blocked" || replicationConsole.starting) return;
    replicationConsole.starting = true;
    replicationConsole.startError = null;
    const started = await triggerReplication(dbName, direction, preview.complete ? preview.counts.expectedWrites : null);
    replicationConsole.starting = false;
    if (started) {
        replicationConsole.mode = "live";
    } else if (!replicationConsole.startError) {
        replicationConsole.startError = "The replication could not be started. Refresh the table and try again.";
    }
};

/** Closing never stops a running replication; the table keeps showing its status. */
const closeReplicationConsole = () => {
    previewRequestId++;
    replicationConsole.open = false;
    replicationConsole.previewLoading = false;
};

const consoleTelemetry = computed(() =>
    replicationConsole.mode === "live"
        ? telemetryMap.value[buildReplicationKey(replicationConsole.dbName, replicationConsole.direction)] ?? null
        : null,
);

const getReplicationProgressLabel = (
    dbName: string,
    direction: ReplicationDirection,
) => {
    const key = buildReplicationKey(dbName, direction);
    const status = replicationStatusMap.value[key];

    if (!status) {
        return "Idle";
    }

    if (status.error) {
        return "Error";
    }

    if (status.state === "not_found") {
        return "Not started";
    }

    const telemetry = telemetryMap.value[key];
    if (telemetry && !status.error) {
        const view = buildLiveView(telemetry, Date.now());
        if (view.stage === "complete") return "completed";
        if (view.progress != null && view.stage !== "preparing") {
            return `${Math.round(view.progress * 100)}%${view.stalled ? " (stalled)" : ""}`;
        }
    }

    if (status.task?.progress != null) {
        return `${status.task.progress}%`;
    }

    if (
        status.task?.changes_done != null &&
        status.task?.total_changes != null
    ) {
        return `${status.task.changes_done}/${status.task.total_changes}`;
    }

    return status.state || "Idle";
};

let compareRequestId = 0;
const fetchCompareDocs = async () => {
    if (!compareDbName.value) {
        return;
    }

    // Search, filter and page changes can overlap; only the latest request may update the list.
    const requestId = ++compareRequestId;
    compareLoading.value = true;
    compareError.value = null;

    try {
        const response = await $fetch<CompareDocsResponse>(
            "/api/datasync/compare-docs",
            {
                method: "POST",
                body: {
                    host: trimmedHost.value,
                    username: username.value,
                    password: password.value,
                    dbName: compareDbName.value,
                    page: comparePage.value,
                    pageSize: comparePageSize.value,
                    search: compareSearch.value,
                    statuses: compareStatusFilters.value,
                },
            },
        );

        if (requestId !== compareRequestId) return;
        compareResult.value = response;
    } catch (error) {
        if (requestId !== compareRequestId) return;
        const message =
            error instanceof Error
                ? error.message
                : "Failed to compare documents.";
        compareError.value = message;
    } finally {
        if (requestId === compareRequestId) {
            compareLoading.value = false;
        }
    }
};

const openCompareDialog = async (dbName: string) => {
    compareDbName.value = dbName;
    compareSearch.value = "";
    comparePage.value = 1;
    compareStatusFilters.value = [
        "local-only",
        "remote-only",
        "both-same-rev",
        "both-different-rev",
    ];
    compareDialogOpen.value = true;
    if (compareDialogRef.value && !compareDialogRef.value.open) {
        compareDialogRef.value.showModal();
    }
    comparePreviousOverflow.value = document.body.style.overflow || null;
    document.body.style.overflow = "hidden";
    await fetchCompareDocs();
};

const closeCompareDialog = () => {
    compareRequestId++;
    compareLoading.value = false;
    compareDialogOpen.value = false;
    compareResult.value = null;
    compareError.value = null;
    if (compareDialogRef.value?.open) {
        compareDialogRef.value.close();
    }
    document.body.style.overflow = comparePreviousOverflow.value || "";
    comparePreviousOverflow.value = null;
};

const goToComparePage = async (page: number) => {
    comparePage.value = page;
    await fetchCompareDocs();
};

const syncDocument = async (
    entry: CompareDocsEntry,
    direction: "down" | "up",
    mode: "safe" | "force",
) => {
    if (!compareDbName.value || !isReady.value) {
        return;
    }

    const key = `${entry.id}:${direction}:${mode}`;
    syncLoadingMap.value[key] = true;

    try {
        const endpoint =
            direction === "down"
                ? "/api/datasync/doc/sync-down"
                : "/api/datasync/doc/sync-up";

        const response = await $fetch<SyncDocResponse>(endpoint, {
            method: "POST",
            body: {
                host: trimmedHost.value,
                username: username.value,
                password: password.value,
                dbName: compareDbName.value,
                docId: entry.id,
                mode,
            },
        });

        syncStatusMap.value[entry.id] = {
            status: response.status,
            error: null,
        };

        await fetchCompareDocs();
    } catch (error: any) {
        const message =
            error?.data?.statusMessage ||
            error?.message ||
            "Failed to sync document.";
        syncStatusMap.value[entry.id] = {
            status: "error",
            error: message,
        };
    } finally {
        syncLoadingMap.value[key] = false;
    }
};

/**
 * Request the database list from the remote CouchDB host via server proxy.
 */
const fetchDatabases = async () => {
    errorMessage.value = null;
    databases.value = [];
    remoteDatabases.value = [];
    localDatabases.value = [];
    lastFetchedAt.value = null;
    dbInfoMap.value = {};

    if (!import.meta.client || !trimmedHost.value || !username.value || !password.value) {
        return;
    }

    isLoading.value = true;
    if (connection.value !== "connected") {
        connection.value = "connecting";
    }

    try {
        const response = await $fetch<RemoteDbsResponse>(
            "/api/datasync/remote-dbs",
            {
                method: "POST",
                body: {
                    host: trimmedHost.value,
                    username: username.value,
                    password: password.value,
                },
            },
        );

        if (!response?.databases || !Array.isArray(response.databases)) {
            throw new Error("Unexpected response from the server.");
        }

        // The login works: remember the address and username, never the password.
        connection.value = "connected";
        savedHost.value = trimmedHost.value;
        savedUsername.value = username.value;
        savedVerified.value = "1";

        databases.value = response.databases;
        remoteDatabases.value = Array.isArray(response.remoteDatabases)
            ? response.remoteDatabases
            : [];
        localDatabases.value = Array.isArray(response.localDatabases)
            ? response.localDatabases
            : [];
        lastFetchedAt.value = new Date().toISOString();
        resetDbInfoState(response.databases);
        isDetailsLoading.value = true;

        const infoEntries = await Promise.all(
            response.databases.map(async (dbName) => ({
                dbName,
                state: await fetchDbInfo(dbName),
            })),
        );

        const nextMap: Record<string, DbInfoState> = {};
        for (const entry of infoEntries) {
            nextMap[entry.dbName] = entry.state;
        }

        dbInfoMap.value = nextMap;
        isDetailsLoading.value = false;
    } catch (error) {
        errorMessage.value = readConnectionError(error);
        connection.value = "failed";
        isDetailsLoading.value = false;
    } finally {
        isLoading.value = false;
    }
};

/**
 * Trigger a refresh of databases and details.
 */
const handleRefresh = async () => {
    await fetchDatabases();
};

/** The server's own message when there is one; a plain sentence for a refused login. */
const readConnectionError = (error: unknown): string => {
    const data = (error as { data?: { statusMessage?: string; message?: string } })?.data;
    const status = (error as { statusCode?: number })?.statusCode;
    if (status === 401 || status === 403) return "The server refused the username or password.";
    const message = data?.statusMessage || data?.message;
    if (message) return message;
    return error instanceof Error ? error.message : "The server did not answer.";
};

/** Checks the form; returns true when a connection can be tried. */
const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    // Same rules as the server (see utils/remote-host.ts): https only, except
    // Tailscale addresses may use http://. "db.example.com" means https://db.example.com.
    let address = form.host.trim();
    if (address && !/^[a-z][a-z0-9+.-]*:\/\//i.test(address)) {
        address = `https://${address}`;
    }
    if (!address) {
        errors.host = "Enter the server address.";
    } else if (!URL.canParse(address)) {
        errors.host = "Enter a server address such as https://db.example.com.";
    } else if (!normalizeRemoteHost(address)) {
        errors.host = "The server must use https:// (http:// is only allowed for Tailscale addresses).";
    } else {
        form.host = address;
    }
    if (!form.username.trim()) errors.username = "Enter the username.";
    if (!form.password) errors.password = "Enter the password.";
    formErrors.value = errors;
    return Object.keys(errors).length === 0;
};

const stopAllReplicationPolling = () => {
    for (const poller of Object.values(replicationPollers.value)) {
        clearInterval(poller);
    }
    replicationPollers.value = {};
};

/** Tries the form's login; the databases load once it works. */
const connect = async () => {
    if (isConnecting.value || !validateForm()) {
        return;
    }
    stopAllReplicationPolling();
    replicationStatusMap.value = {};
    telemetryMap.value = {};
    closeReplicationConsole();
    host.value = form.host.trim().replace(/\/+$/, "");
    username.value = form.username.trim();
    password.value = form.password;
    connection.value = "idle";
    await fetchDatabases();
};

/** Back to the form, keeping the current values to edit. */
const changeConnection = () => {
    stopAllReplicationPolling();
    closeReplicationConsole();
    form.host = host.value || form.host;
    form.username = username.value || form.username;
    form.password = password.value || form.password;
    errorMessage.value = null;
    connection.value = "idle";
};

/** Removes the saved login from this browser and goes back to the form. */
const forgetLogin = () => {
    stopAllReplicationPolling();
    closeReplicationConsole();
    telemetryMap.value = {};
    savedHost.value = "";
    savedUsername.value = "";
    savedVerified.value = "";
    try {
        window.localStorage.removeItem("database-datasync-password");
    } catch {
        // ignore unavailable storage
    }
    form.password = "";
    password.value = "";
    databases.value = [];
    errorMessage.value = null;
    connection.value = "idle";
};

type DbStateTone = "good" | "info" | "warn" | "bad" | "muted";
/** One readable state per database, from its local and remote info. */
const getDbState = (dbName: string): { label: string; tone: DbStateTone; busy?: boolean } => {
    if (
        isReplicationActive(replicationStatusMap.value[buildReplicationKey(dbName, "down")]) ||
        isReplicationActive(replicationStatusMap.value[buildReplicationKey(dbName, "up")])
    ) {
        return { label: "Replicating…", tone: "warn", busy: true };
    }
    const state = dbInfoMap.value[dbName];
    if (!state || state.isLoading) return { label: "Checking…", tone: "muted", busy: true };
    if (state.error || !state.info) return { label: "Could not read", tone: "bad" };
    const { local, remote } = state.info;
    if (!local) return { label: "Only on remote", tone: "bad" };
    if (!remote) return { label: "Only here", tone: "info" };
    if (local.doc_count === remote.doc_count) return { label: "In sync", tone: "good" };
    return (local.doc_count ?? 0) > (remote.doc_count ?? 0)
        ? { label: "More here", tone: "info" }
        : { label: "More on remote", tone: "warn" };
};

const replicationDirections: ReplicationDirection[] = ["down", "up"];

/** "Down: 40% · Up: completed", only for directions that ran. */
const getReplicationSummary = (dbName: string): string =>
    (["down", "up"] as const)
        .filter((direction) => replicationStatusMap.value[buildReplicationKey(dbName, direction)])
        .map((direction) => `${direction === "down" ? "Down" : "Up"}: ${getReplicationProgressLabel(dbName, direction)}`)
        .join(" · ");
</script>

<template>

    <section class="ds-root ds">
        <ConflictResolver v-if="conflictDatabase" :db-name="conflictDatabase" :doc-id="conflictDocId ?? undefined" :host="trimmedHost" :username="username" :password="password" @close="conflictDatabase = null; conflictDocId = null" @resolved="fetchCompareDocs" />
        <!-- Not connected: step 1 of a small wizard. The databases table only exists once connected. -->
        <div v-if="connection !== 'connected'" class="ds-wizard">
            <ol class="ds-steps" aria-label="Data sync steps">
                <li class="is-now" aria-current="step"><span>1</span> Connect to the remote server</li>
                <li><span>2</span> Compare and replicate databases</li>
            </ol>

            <form class="ds-card" novalidate @submit.prevent="connect">
                <header class="ds-card__head">
                    <h2>Connect to a remote CouchDB</h2>
                    <p>
                        Compare and replicate this site's databases with another CouchDB server.
                        The address and username are saved in this browser once the connection works;
                        the password is never stored in the browser.
                    </p>
                </header>

                <label class="ds-field">
                    <span class="ds-label">Server address</span>
                    <input
                        v-model="form.host"
                        type="url"
                        inputmode="url"
                        placeholder="https://db.example.com"
                        autocomplete="url"
                        spellcheck="false"
                        :aria-invalid="Boolean(formErrors.host)"
                        :disabled="isConnecting"
                    />
                    <span v-if="formErrors.host" class="ds-error">{{ formErrors.host }}</span>
                    <span v-else class="ds-hint">The CouchDB server's address; it must use https:// and be included in the server's NUXT_DATASYNC_ALLOWED_HOSTS allowlist.</span>
                </label>

                <div class="ds-row">
                    <label class="ds-field">
                        <span class="ds-label">Username</span>
                        <input
                            v-model="form.username"
                            type="text"
                            autocomplete="username"
                            spellcheck="false"
                            :aria-invalid="Boolean(formErrors.username)"
                            :disabled="isConnecting"
                        />
                        <span v-if="formErrors.username" class="ds-error">{{ formErrors.username }}</span>
                        <span v-else class="ds-hint">A CouchDB admin or service account.</span>
                    </label>
                    <div class="ds-field">
                        <span id="ds-password-label" class="ds-label">Password</span>
                        <span class="ds-password">
                            <input
                                id="ds-password"
                                aria-labelledby="ds-password-label"
                                v-model="form.password"
                                :type="showPassword ? 'text' : 'password'"
                                autocomplete="current-password"
                                :aria-invalid="Boolean(formErrors.password)"
                                :disabled="isConnecting"
                            />
                            <button type="button" class="ds-link" :aria-pressed="showPassword" @click="showPassword = !showPassword">
                                {{ showPassword ? "Hide" : "Show" }}
                            </button>
                        </span>
                        <span v-if="formErrors.password" class="ds-error">{{ formErrors.password }}</span>
                        <span v-else class="ds-hint">Never saved in this browser; required again after a reload.</span>
                    </div>
                </div>

                <div v-if="isConnecting" class="ds-status ds-status--busy" role="status">
                    <span class="ds-spinner" aria-hidden="true" />
                    <span>Connecting to <strong>{{ hostLabel }}</strong> as {{ username }}…</span>
                </div>
                <div v-else-if="connection === 'failed'" class="ds-status ds-status--bad" role="alert">
                    <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6" /><path d="M10 5.5v5.5M10 13.6v.9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
                    <span>
                        <strong>Could not connect to {{ hostLabel }}.</strong>
                        {{ errorMessage }}
                        <span class="ds-status__hint">Check the address, username and password, then try again.</span>
                    </span>
                </div>

                <div class="ds-actions">
                    <button v-if="hasSavedLogin" type="button" class="ds-link ds-link--muted" :disabled="isConnecting" @click="forgetLogin">
                        Forget saved login
                    </button>
                    <button type="submit" class="ds-btn ds-btn--primary" :disabled="isConnecting">
                        <span v-if="isConnecting" class="ds-spinner ds-spinner--light" aria-hidden="true" />
                        {{ isConnecting ? "Connecting…" : connection === "failed" ? "Try again" : "Connect" }}
                    </button>
                </div>
            </form>
        </div>

        <!-- Connected: who we talk to, then the databases. -->
        <template v-else>
            <div class="ds-bar" role="status">
                <span class="ds-dot" :class="{ 'is-busy': isRefreshing }" aria-hidden="true" />
                <div class="ds-bar__text">
                    <strong>{{ isRefreshing ? "Refreshing" : "Connected to" }} {{ hostLabel }}</strong>
                    <span>
                        as {{ username }} · {{ databases.length }} database{{ databases.length === 1 ? "" : "s" }}
                        ({{ remoteDatabases.length }} remote, {{ localDatabases.length }} here)<template v-if="checkedAt"> · checked {{ checkedAt }}</template>
                    </span>
                </div>
                <div class="ds-bar__actions">
                    <button type="button" class="ds-link ds-link--muted" :disabled="isLoading" @click="forgetLogin">Forget login</button>
                    <button type="button" class="ds-link" :disabled="isLoading" @click="changeConnection">Change connection</button>
                    <button type="button" class="ds-btn" :disabled="isLoading" @click="handleRefresh">
                        <span v-if="isRefreshing" class="ds-spinner" aria-hidden="true" />
                        {{ isRefreshing ? "Refreshing…" : "Refresh" }}
                    </button>
                </div>
            </div>

            <div class="ds-table-wrap">
                <table class="ds-table">
                    <thead>
                        <tr>
                            <th scope="col">Database</th>
                            <th scope="col">State</th>
                            <th scope="col">Documents <small>here / remote</small></th>
                            <th scope="col">Size <small>here / remote</small></th>
                            <th scope="col"><span class="ds-sr">Actions</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-if="!sortedDatabases.length">
                            <td colspan="5" class="ds-empty">The server has no databases to sync with this site.</td>
                        </tr>
                        <tr v-for="db in sortedDatabases" :key="db">
                            <td class="ds-name"><code>{{ db }}</code></td>
                            <td>
                                <span class="ds-badge" :class="`ds-badge--${getDbState(db).tone}`">
                                    <span v-if="getDbState(db).busy" class="ds-spinner ds-spinner--small" aria-hidden="true" />
                                    {{ getDbState(db).label }}
                                </span>
                            </td>
                            <td class="ds-nums">
                                {{ dbInfoMap[db]?.info?.local?.doc_count ?? "–" }}
                                <span class="ds-muted">/</span>
                                {{ dbInfoMap[db]?.info?.remote?.doc_count ?? "–" }}
                            </td>
                            <td class="ds-nums">
                                {{ formatBytes(dbInfoMap[db]?.info?.local?.sizes?.file) }}
                                <span class="ds-muted">/</span>
                                {{ formatBytes(dbInfoMap[db]?.info?.remote?.sizes?.file) }}
                            </td>
                            <td class="ds-row-actions">
                                <div class="ds-row-buttons">
                                    <button
                                        type="button"
                                        class="ds-btn ds-btn--small"
                                        title="Copy the remote database into this site's database"
                                        :disabled="replicationLoadingMap[buildReplicationKey(db, 'down')] || !canReplicateDown(db)"
                                        @click="openReplicationConsole(db, 'down')"
                                    >
                                        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v10M3.5 8.5 8 13l4.5-4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
                                        {{ replicationLoadingMap[buildReplicationKey(db, "down")] ? "Starting…" : "Replicate down" }}
                                    </button>
                                    <button
                                        type="button"
                                        class="ds-btn ds-btn--small"
                                        title="Copy this site's database to the remote server"
                                        :disabled="replicationLoadingMap[buildReplicationKey(db, 'up')] || !canReplicateUp(db)"
                                        @click="openReplicationConsole(db, 'up')"
                                    >
                                        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13.5v-10M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
                                        {{ replicationLoadingMap[buildReplicationKey(db, "up")] ? "Starting…" : "Replicate up" }}
                                    </button>
                                    <button type="button" class="ds-btn ds-btn--small" :disabled="compareLoading" @click="openCompareDialog(db)">
                                        Compare docs
                                    </button>
                                    <button type="button" class="ds-btn ds-btn--small" @click="conflictDocId = null; conflictDatabase = db">Resolve conflicts</button>
                                </div>
                                <p v-if="getReplicationSummary(db)" class="ds-muted ds-small">{{ getReplicationSummary(db) }}</p>
                                <div v-if="telemetryMap[buildReplicationKey(db, 'down')] || telemetryMap[buildReplicationKey(db, 'up')]" class="ds-live-links">
                                    <template v-for="direction in replicationDirections" :key="direction">
                                        <button
                                            v-if="telemetryMap[buildReplicationKey(db, direction)]"
                                            type="button"
                                            class="ds-live-link"
                                            :class="{
                                                'is-active': isReplicationActive(replicationStatusMap[buildReplicationKey(db, direction)]),
                                                'is-failed': telemetryMap[buildReplicationKey(db, direction)]?.stage === 'failed',
                                            }"
                                            :aria-label="`Open the live view of the ${direction === 'down' ? 'down' : 'up'} replication of ${db}`"
                                            @click="openLiveView(db, direction)"
                                        >
                                            <span class="ds-live-link__dot" aria-hidden="true" />
                                            Live view {{ direction === "down" ? "↓" : "↑" }}
                                        </button>
                                    </template>
                                </div>
                                <template v-for="direction in replicationDirections" :key="direction">
                                    <p v-if="replicationStatusMap[buildReplicationKey(db, direction)]?.error" class="ds-error ds-small">
                                        {{ direction === "down" ? "Down" : "Up" }}: {{ replicationStatusMap[buildReplicationKey(db, direction)]?.error }}
                                    </p>
                                    <p v-else-if="replicationStatusMap[buildReplicationKey(db, direction)]?.warning" class="ds-warn ds-small">
                                        {{ direction === "down" ? "Down" : "Up" }}: {{ replicationStatusMap[buildReplicationKey(db, direction)]?.warning }}
                                    </p>
                                </template>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </template>

        <ReplicationConsole
            :open="replicationConsole.open"
            :db-name="replicationConsole.dbName"
            :direction="replicationConsole.direction"
            :remote-label="hostLabel"
            :mode="replicationConsole.mode"
            :preview-loading="replicationConsole.previewLoading"
            :preview-error="replicationConsole.previewError"
            :preview="replicationConsole.preview"
            :starting="replicationConsole.starting"
            :start-error="replicationConsole.startError"
            :telemetry="consoleTelemetry"
            @close="closeReplicationConsole"
            @confirm="confirmReplication"
            @rerun="runReplicationPreview"
            @resolve="conflictDocId = $event; conflictDatabase = replicationConsole.dbName"
        />

        <dialog
            ref="compareDialogRef"
            v-show="compareDialogOpen"
            class="backdrop:bg-black/50 m-0 h-dvh w-screen max-w-none max-h-none overflow-hidden rounded-none p-6"
        >
            <div
                class="flex h-full flex-col bg-white border border-gray-200 shadow-2xl rounded-2xl overflow-hidden"
            >
                <div
                    class="border-b border-gray-200 px-6 py-4 flex items-center justify-between"
                >
                    <div>
                        <p
                            class="text-xs uppercase tracking-wide text-orange-500"
                        >
                            Document comparison
                        </p>
                        <h2 class="text-lg font-semibold text-gray-900">
                            {{ compareDbName }}
                        </h2>
                    </div>
                    <button
                        type="button"
                        class="text-sm font-medium text-gray-600 hover:text-gray-900"
                        @click="closeCompareDialog"
                    >
                        Close
                    </button>
                </div>
                <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-6 py-4">
                    <div class="flex flex-wrap items-center gap-3">
                        <input
                            v-model="compareSearch"
                            type="text"
                            placeholder="Search document id"
                            class="block w-full max-w-xs rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-orange-500 focus:ring-2 focus:ring-orange-500/70 focus:outline-none"
                        />
                        <div class="text-xs text-gray-500">
                            {{ compareResult?.total ?? 0 }} documents
                        </div>
                        <div
                            class="flex flex-wrap items-center gap-3 text-xs text-gray-500"
                        >
                            <label class="inline-flex items-center gap-1">
                                <input
                                    v-model="compareStatusFilters"
                                    type="checkbox"
                                    value="local-only"
                                    class="text-orange-600 focus:ring-orange-500"
                                />
                                Local only:
                                {{ compareResult?.counts?.["local-only"] ?? 0 }}
                            </label>
                            <span class="text-gray-300">·</span>
                            <label class="inline-flex items-center gap-1">
                                <input
                                    v-model="compareStatusFilters"
                                    type="checkbox"
                                    value="remote-only"
                                    class="text-orange-600 focus:ring-orange-500"
                                />
                                Remote only:
                                {{
                                    compareResult?.counts?.["remote-only"] ?? 0
                                }}
                            </label>
                            <span class="text-gray-300">·</span>
                            <label class="inline-flex items-center gap-1">
                                <input
                                    v-model="compareStatusFilters"
                                    type="checkbox"
                                    value="both-same-rev"
                                    class="text-orange-600 focus:ring-orange-500"
                                />
                                Same rev:
                                {{
                                    compareResult?.counts?.["both-same-rev"] ??
                                    0
                                }}
                            </label>
                            <span class="text-gray-300">·</span>
                            <label class="inline-flex items-center gap-1">
                                <input
                                    v-model="compareStatusFilters"
                                    type="checkbox"
                                    value="both-different-rev"
                                    class="text-orange-600 focus:ring-orange-500"
                                />
                                Different rev:
                                {{
                                    compareResult?.counts?.[
                                        "both-different-rev"
                                    ] ?? 0
                                }}
                            </label>
                        </div>
                    </div>

                    <div v-if="compareError" class="text-sm text-red-600">
                        {{ compareError }}
                    </div>
                    <div
                        v-else-if="compareLoading"
                        class="text-sm text-gray-500"
                    >
                        Loading documents…
                    </div>
                    <div
                        v-else
                        class="min-h-0 flex-1 overflow-auto border border-gray-200 rounded-lg"
                    >
                        <table
                            class="min-w-full divide-y divide-gray-200 text-sm"
                        >
                            <thead class="bg-gray-50">
                                <tr>
                                    <th
                                        class="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase"
                                    >
                                        Doc ID
                                    </th>
                                    <th
                                        class="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase"
                                    >
                                        Local Rev
                                    </th>
                                    <th
                                        class="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase"
                                    >
                                        Remote Rev
                                    </th>
                                    <th
                                        class="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase"
                                    >
                                        Status
                                    </th>
                                    <th
                                        class="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase"
                                    >
                                        Actions
                                    </th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-gray-100">
                                <tr v-if="!compareEntries.length">
                                    <td
                                        colspan="5"
                                        class="px-3 py-3 text-gray-500"
                                    >
                                        No documents found.
                                    </td>
                                </tr>
                                <tr
                                    v-for="entry in compareEntries"
                                    :key="entry.id"
                                >
                                    <td class="px-3 py-2 text-gray-700">
                                        {{ entry.id }}
                                    </td>
                                    <td class="px-3 py-2 text-gray-700">
                                        {{ entry.localRev ?? "-" }}
                                    </td>
                                    <td class="px-3 py-2 text-gray-700">
                                        {{ entry.remoteRev ?? "-" }}
                                    </td>
                                    <td class="px-3 py-2 text-gray-600">
                                        {{ entry.status }}
                                    </td>
                                    <td class="px-3 py-2 text-gray-700">
                                        <div
                                            class="flex flex-wrap items-center gap-2"
                                        >
                                            <button type="button" class="ds-btn ds-btn--small" @click="conflictDocId = entry.id; conflictDatabase = compareDbName">Compare / resolve revisions</button>
                                            <button
                                                type="button"
                                                class="inline-flex items-center rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                                                :disabled="
                                                    syncLoadingMap[
                                                        `${entry.id}:down:safe`
                                                    ]
                                                "
                                                @click="
                                                    syncDocument(
                                                        entry,
                                                        'down',
                                                        'safe',
                                                    )
                                                "
                                            >
                                                <span
                                                    v-if="
                                                        syncLoadingMap[
                                                            `${entry.id}:down:safe`
                                                        ]
                                                    "
                                                    >Syncing…</span
                                                >
                                                <span v-else>Down Safe</span>
                                            </button>
                                            <button
                                                type="button"
                                                class="inline-flex items-center rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                                                :disabled="
                                                    syncLoadingMap[
                                                        `${entry.id}:down:force`
                                                    ]
                                                "
                                                @click="
                                                    syncDocument(
                                                        entry,
                                                        'down',
                                                        'force',
                                                    )
                                                "
                                            >
                                                <span
                                                    v-if="
                                                        syncLoadingMap[
                                                            `${entry.id}:down:force`
                                                        ]
                                                    "
                                                    >Syncing…</span
                                                >
                                                <span v-else>Down Force</span>
                                            </button>
                                            <button
                                                type="button"
                                                class="inline-flex items-center rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                                                :disabled="
                                                    syncLoadingMap[
                                                        `${entry.id}:up:safe`
                                                    ]
                                                "
                                                @click="
                                                    syncDocument(
                                                        entry,
                                                        'up',
                                                        'safe',
                                                    )
                                                "
                                            >
                                                <span
                                                    v-if="
                                                        syncLoadingMap[
                                                            `${entry.id}:up:safe`
                                                        ]
                                                    "
                                                    >Syncing…</span
                                                >
                                                <span v-else>Up Safe</span>
                                            </button>
                                            <button
                                                type="button"
                                                class="inline-flex items-center rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                                                :disabled="
                                                    syncLoadingMap[
                                                        `${entry.id}:up:force`
                                                    ]
                                                "
                                                @click="
                                                    syncDocument(
                                                        entry,
                                                        'up',
                                                        'force',
                                                    )
                                                "
                                            >
                                                <span
                                                    v-if="
                                                        syncLoadingMap[
                                                            `${entry.id}:up:force`
                                                        ]
                                                    "
                                                    >Syncing…</span
                                                >
                                                <span v-else>Up Force</span>
                                            </button>
                                        </div>
                                        <div
                                            v-if="
                                                syncStatusMap[entry.id]?.error
                                            "
                                            class="text-xs text-red-500 mt-1"
                                        >
                                            {{ syncStatusMap[entry.id]?.error }}
                                        </div>
                                        <div
                                            v-else-if="
                                                syncStatusMap[entry.id]?.status
                                            "
                                            class="text-xs text-gray-500 mt-1"
                                        >
                                            {{
                                                syncStatusMap[entry.id]?.status
                                            }}
                                        </div>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <div class="flex shrink-0 items-center justify-between">
                        <button
                            type="button"
                            class="text-sm font-medium text-gray-600 hover:text-gray-900 disabled:opacity-50"
                            :disabled="(compareResult?.page ?? 1) <= 1"
                            @click="
                                goToComparePage((compareResult?.page ?? 1) - 1)
                            "
                        >
                            Previous
                        </button>
                        <div class="text-xs text-gray-500">
                            Page {{ compareResult?.page ?? 1 }} of
                            {{ compareResult?.totalPages ?? 1 }}
                        </div>
                        <button
                            type="button"
                            class="text-sm font-medium text-gray-600 hover:text-gray-900 disabled:opacity-50"
                            :disabled="
                                (compareResult?.page ?? 1) >=
                                (compareResult?.totalPages ?? 1)
                            "
                            @click="
                                goToComparePage((compareResult?.page ?? 1) + 1)
                            "
                        >
                            Next
                        </button>
                    </div>
                </div>
            </div>
        </dialog>
    </section>
</template>

<style scoped>
/* Admin look: the admin_workspace tokens when the shell provides them, plain fallbacks otherwise. */
.ds-root {
    --ds-ink: var(--aw-ink, #0f1319);
    --ds-muted: var(--aw-muted, #67707d);
    --ds-line: var(--aw-line, #e5e8ed);
    --ds-line-strong: var(--aw-line-strong, #d3d8df);
    --ds-surface: var(--aw-surface, #fff);
    --ds-sunken: var(--aw-sunken, #f6f7f9);
    --ds-accent: var(--aw-accent, #2447d6);
    --ds-accent-soft: var(--aw-accent-soft, #e7edff);
    --ds-accent-text: var(--aw-accent-text, #2447d6);
    --ds-good: #067647;
    --ds-good-soft: #e3f4ea;
    --ds-warn: #9a5b00;
    --ds-warn-soft: #fdf0d5;
    --ds-bad: var(--aw-bad, #b42318);
    --ds-bad-soft: #fdecea;
    --ds-radius: var(--aw-radius, 12px);
    --ds-radius-sm: var(--aw-radius-sm, 8px);
    display: grid;
    gap: 1.25rem;
    align-content: start;
    padding: 0.5rem 0 3rem;
    color: var(--ds-ink);
    font-size: 0.875rem;
    line-height: 1.5;
}

.ds-root,
.ds-root * {
    box-sizing: border-box;
}

.ds-root :where(h1, h2, h3, h4, p, ul, ol, li, table, thead, tbody, tr, th, td, label) {
    margin: 0;
}

.ds-root :where(button, input) {
    font: inherit;
}

.ds-root table {
    border-collapse: collapse;
    width: 100%;
}

/* Wizard */
.ds-wizard { display: grid; gap: 1rem; justify-items: center; padding-top: 1.5rem; }
.ds-steps { display: flex; flex-wrap: wrap; gap: 0.5rem 1.5rem; width: min(40rem, 100%); padding: 0; list-style: none; color: var(--ds-muted); font-size: 0.8125rem; }
.ds-steps li { display: inline-flex; gap: 0.5rem; align-items: center; }
.ds-steps li span { display: grid; place-items: center; width: 1.5rem; height: 1.5rem; border: 1px solid var(--ds-line-strong); border-radius: 50%; font-size: 0.75rem; font-weight: 600; }
.ds-steps li.is-now { color: var(--ds-ink); font-weight: 600; }
.ds-steps li.is-now span { border-color: var(--ds-accent); background: var(--ds-accent); color: #fff; }
.ds-card { display: grid; gap: 1rem; width: min(40rem, 100%); padding: 1.5rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius); background: var(--ds-surface); box-shadow: 0 1px 2px rgb(15 19 25 / 0.04); }
.ds-card__head { display: grid; gap: 0.35rem; }
.ds-card__head h2 { font-family: var(--aw-font-display, inherit); font-size: 1.2rem; font-weight: 650; letter-spacing: -0.015em; }
.ds-card__head p { color: var(--ds-muted); }
.ds-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.ds-field { display: grid; gap: 0.35rem; align-content: start; min-width: 0; }
.ds-label { font-size: 0.8125rem; font-weight: 600; }
.ds-field input { width: 100%; min-width: 0; padding: 0.55rem 0.7rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-sm); background: var(--ds-surface); color: inherit; }
.ds-field input:focus-visible { outline: 2px solid var(--ds-accent-soft); border-color: var(--ds-accent); }
.ds-field input[aria-invalid="true"] { border-color: var(--ds-bad); }
.ds-field input:disabled { background: var(--ds-sunken); }
.ds-password { position: relative; display: block; }
.ds-password input { padding-right: 4rem; }
.ds-password .ds-link { position: absolute; top: 50%; right: 0.6rem; transform: translateY(-50%); }
.ds-hint { color: var(--ds-muted); font-size: 0.78rem; }
.ds-error { color: var(--ds-bad); font-size: 0.78rem; }
.ds-warn { color: var(--ds-warn); }
.ds-status { display: flex; gap: 0.6rem; align-items: flex-start; padding: 0.75rem 0.85rem; border-radius: var(--ds-radius-sm); }
.ds-status svg { flex: none; width: 1.15rem; height: 1.15rem; margin-top: 0.1rem; }
.ds-status--busy { align-items: center; background: var(--ds-accent-soft); color: var(--ds-accent-text); }
.ds-status--bad { border: 1px solid color-mix(in srgb, var(--ds-bad) 30%, transparent); background: var(--ds-bad-soft); color: var(--ds-bad); }
.ds-status__hint { display: block; margin-top: 0.2rem; color: var(--ds-ink); opacity: 0.75; }
.ds-actions { display: flex; flex-wrap: wrap; gap: 0.75rem 1rem; align-items: center; justify-content: flex-end; padding-top: 0.25rem; }

/* Buttons and links */
.ds-btn { display: inline-flex; gap: 0.4rem; align-items: center; justify-content: center; min-height: 2.25rem; padding: 0.4rem 0.85rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-sm); background: var(--ds-surface); color: inherit; font-size: 0.8125rem; font-weight: 500; white-space: nowrap; cursor: pointer; transition: transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease; }
.ds-btn svg { width: 0.95rem; height: 0.95rem; }
.ds-btn:hover:not(:disabled) { border-color: var(--ds-accent); color: var(--ds-accent-text); transform: translateY(-1px); }
.ds-btn:active:not(:disabled) { transform: translateY(0) scale(0.98); }
.ds-btn:focus-visible, .ds-link:focus-visible { outline: 2px solid var(--ds-accent); outline-offset: 2px; }
.ds-btn:disabled { opacity: 0.5; cursor: default; }
.ds-btn--primary { min-width: 7.5rem; border-color: var(--ds-accent); background: var(--ds-accent); color: #fff; }
.ds-btn--primary:hover:not(:disabled) { color: #fff; box-shadow: 0 3px 10px color-mix(in srgb, var(--ds-accent) 28%, transparent); }
.ds-btn--small { min-height: 2rem; padding: 0.3rem 0.65rem; font-size: 0.78rem; }
.ds-link { padding: 0; border: 0; background: none; color: var(--ds-accent-text); font-size: 0.8125rem; cursor: pointer; }
.ds-link:hover:not(:disabled) { text-decoration: underline; }
.ds-link--muted { color: var(--ds-muted); }
.ds-link:disabled { opacity: 0.5; cursor: default; }
@media (prefers-reduced-motion: reduce) { .ds-btn { transition: none; } .ds-btn:hover:not(:disabled), .ds-btn:active:not(:disabled) { transform: none; } }

/* Spinner */
.ds-spinner { flex: none; width: 1rem; height: 1rem; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: ds-spin 0.8s linear infinite; }
.ds-spinner--light { color: #fff; }
.ds-spinner--small { width: 0.7rem; height: 0.7rem; border-width: 1.5px; }
@keyframes ds-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ds-spinner { animation-duration: 2.4s; } }

/* Connected */
.ds-bar { display: flex; flex-wrap: wrap; gap: 0.75rem 1rem; align-items: center; padding: 0.85rem 1rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius); background: var(--ds-surface); }
.ds-dot { flex: none; width: 0.65rem; height: 0.65rem; border-radius: 50%; background: var(--ds-good); box-shadow: 0 0 0 4px var(--ds-good-soft); }
.ds-dot.is-busy { background: var(--ds-accent); box-shadow: 0 0 0 4px var(--ds-accent-soft); }
.ds-bar__text { display: grid; flex: 1 1 18rem; min-width: 0; }
.ds-bar__text span { color: var(--ds-muted); font-size: 0.8125rem; }
.ds-bar__actions { display: flex; flex-wrap: wrap; gap: 0.6rem 1rem; align-items: center; }

.ds-table-wrap { overflow-x: auto; border: 1px solid var(--ds-line); border-radius: var(--ds-radius); background: var(--ds-surface); }
.ds-table th { padding: 0.6rem 0.9rem; color: var(--ds-muted); font-family: var(--aw-font-label, ui-monospace, monospace); font-size: 0.6875rem; font-weight: 500; letter-spacing: 0.06em; text-align: left; text-transform: uppercase; white-space: nowrap; }
.ds-table th small { margin-left: 0.25rem; font-size: 0.625rem; letter-spacing: 0.02em; text-transform: none; opacity: 0.8; }
.ds-table td { padding: 0.7rem 0.9rem; border-top: 1px solid var(--ds-line); vertical-align: top; }
.ds-table tbody tr:hover { background: var(--ds-sunken); }
.ds-name code { font-family: var(--aw-font-mono, ui-monospace, monospace); font-size: 0.8125rem; font-weight: 500; }
.ds-nums { font-variant-numeric: tabular-nums; white-space: nowrap; }
.ds-muted { color: var(--ds-muted); }
.ds-small { margin-top: 0.3rem; font-size: 0.75rem; }
.ds-empty { padding: 2.5rem 1rem !important; color: var(--ds-muted); text-align: center; }
.ds-row-actions { min-width: 22rem; }
.ds-row-buttons { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.ds-badge { display: inline-flex; gap: 0.35rem; align-items: center; padding: 0.15rem 0.55rem; border-radius: 999px; font-size: 0.75rem; font-weight: 600; white-space: nowrap; }
.ds-badge--good { background: var(--ds-good-soft); color: var(--ds-good); }
.ds-badge--info { background: var(--ds-accent-soft); color: var(--ds-accent-text); }
.ds-badge--warn { background: var(--ds-warn-soft); color: var(--ds-warn); }
.ds-badge--bad { background: var(--ds-bad-soft); color: var(--ds-bad); }
.ds-badge--muted { background: var(--ds-sunken); color: var(--ds-muted); }
.ds-live-links { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.35rem; }
.ds-live-link { display: inline-flex; gap: 0.4rem; align-items: center; padding: 0.15rem 0.6rem 0.15rem 0.45rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #070c18; color: #b9c4d8; font-family: var(--aw-font-mono, ui-monospace, monospace); font-size: 0.6875rem; letter-spacing: 0.06em; cursor: pointer; }
.ds-live-link:hover { color: #edf2fb; border-color: #8be9ff; }
.ds-live-link:focus-visible { outline: 2px solid var(--ds-accent); outline-offset: 2px; }
.ds-live-link__dot { width: 6px; height: 6px; border-radius: 50%; background: #57f2a8; }
.ds-live-link.is-active .ds-live-link__dot { background: #8be9ff; box-shadow: 0 0 6px #8be9ff; animation: ds-live 1.2s ease-in-out infinite; }
.ds-live-link.is-failed .ds-live-link__dot { border-radius: 1px; background: #ff5c6c; transform: rotate(45deg); }
@keyframes ds-live { 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) { .ds-live-link.is-active .ds-live-link__dot { animation: none; } }
.ds-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (max-width: 640px) {
    .ds-row { grid-template-columns: minmax(0, 1fr); }
    .ds-card { padding: 1.1rem; }
    .ds-actions .ds-btn--primary { flex: 1 1 100%; min-height: 2.75rem; }
    .ds-bar__actions { width: 100%; }
}
</style>
