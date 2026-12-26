<script setup lang="ts">
import {
    computed,
    defineAsyncComponent,
    nextTick,
    onBeforeUnmount,
    onMounted,
    ref,
    shallowRef,
    type ComponentPublicInstance,
    watch,
} from "vue";
import { normalizePagePath, resolveContentPreviewPath } from "#content/utils/page";
import type ContentAdminWorkbenchComponent from "#content/app/components/admin/ContentAdminWorkbench.vue";
import type { ContentExperiment } from "#content/types/content-experiment";
import type { ContentPageSummary } from "#content/types/content-page";
import type { MinimalContentDocument } from "#content/app/utils/contentBuilder";
import type { InlinePreviewPropHint } from "#content/app/utils/inline-preview-prop-path";
import { useControlPlaneBridge } from "#content/app/composables/useControlPlaneBridge";

type ContentAdminWorkbenchProps = InstanceType<
    typeof ContentAdminWorkbenchComponent
>["$props"];
type ContentAdminWorkbenchExpose = {
    focusPropFromPreview?: (payload: {
        uid: string;
        path: string;
        propPath: string;
        sectionId?: string;
        hint?: InlinePreviewPropHint;
    }) => void;
};
type WorkbenchComponentInstance = ComponentPublicInstance<
    ContentAdminWorkbenchExpose
> & {
    $?: {
        exposed?: ContentAdminWorkbenchExpose;
    };
};
type InlinePreviewPropClickPayload = {
    uid: string;
    path: string;
    propPath: string;
    sectionId?: string;
    hint?: InlinePreviewPropHint;
};
type InlineFontPreviewPayload = {
    sansFamily: string;
    displayFamily: string;
    cssHrefs: string[];
};
type InlineThemePreviewPayload = {
    tokens: Record<string, string>;
};

const normalizeFontPreviewPayload = (
    payload: InlineFontPreviewPayload | null | undefined,
): InlineFontPreviewPayload | null => {
    if (!payload) {
        return null;
    }

    const sansFamily =
        typeof payload.sansFamily === "string" ? payload.sansFamily : "";
    const displayFamily =
        typeof payload.displayFamily === "string" ? payload.displayFamily : "";
    const cssHrefs = Array.isArray(payload.cssHrefs)
        ? payload.cssHrefs
              .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
              .filter((entry) => entry.length > 0)
        : [];

    return {
        sansFamily,
        displayFamily,
        cssHrefs: [...cssHrefs],
    };
};

const normalizeThemePreviewPayload = (
    payload: InlineThemePreviewPayload | null | undefined,
): InlineThemePreviewPayload | null => {
    if (!payload || typeof payload !== "object") {
        return null;
    }

    if (!payload.tokens || typeof payload.tokens !== "object") {
        return {
            tokens: {},
        };
    }

    const normalizedTokens: Record<string, string> = {};
    for (const [key, value] of Object.entries(payload.tokens)) {
        if (typeof key !== "string" || !key.startsWith("--")) {
            continue;
        }
        const normalizedValue =
            typeof value === "string" ? value.trim() : String(value ?? "").trim();
        if (!normalizedValue) {
            continue;
        }
        normalizedTokens[key] = normalizedValue;
    }

    return {
        tokens: normalizedTokens,
    };
};

const props = defineProps<{
    previewBaseUrl?: string | null;
    initialPath?: string;
    iframeTitle?: string;
    workbench?: Partial<ContentAdminWorkbenchProps>;
}>();

const ContentAdminWorkbench = defineAsyncComponent(() =>
    import("#content/app/components/admin/ContentAdminWorkbench.vue"),
);

const runtimeConfig = useRuntimeConfig();
const route = useRoute();

const iframeRef = ref<HTMLIFrameElement | null>(null);
const previewFrameRef = ref<HTMLDivElement | null>(null);
const workbenchRef =
    ref<ComponentPublicInstance<ContentAdminWorkbenchExpose> | null>(null);
const isIframeReady = ref(false);
const isPreviewClientReady = ref(false);
const latestDocument = shallowRef<MinimalContentDocument | null>(null);
const latestPreviewDocument = shallowRef<MinimalContentDocument | null>(null);
const previewForceMotion = ref(false);
const selectedSummary = ref<ContentPageSummary | null>(null);
const cacheBuster = ref(Date.now());
const resolvedBaseUrl = ref<string>("");
const isClientReady = ref(false);
const workbenchProps = computed(() => ({
    // hidePreview: true,
    ...(props.workbench ?? {}),
}));

const initialPath = computed(() => normalizePagePath(props.initialPath ?? "/"));
const activePath = ref(initialPath.value);
const previewPath = computed(() => resolveContentPreviewPath(activePath.value));
const workbenchInstanceKey = ref(0);
const hasUnsavedChanges = ref(false);
const sidebarWidth = ref(630);
const pendingFocusTarget = ref<{
    uid: string;
    path: string;
    mode?: "flash" | "lock" | "clear";
    propPath?: string;
    scrollBlock?: ScrollLogicalPosition;
    forceScroll?: boolean;
} | null>(null);
const pendingLiveUpdate = ref(false);
const pendingFontPreview = ref(false);
const latestFontPreview = ref<InlineFontPreviewPayload | null>(null);
const pendingThemePreview = ref(false);
const latestThemePreview = ref<InlineThemePreviewPayload | null>(null);
const dividerRef = ref<HTMLDivElement | null>(null);
const isDraggingDivider = ref(false);
const pendingDividerDrag = ref(false);
const dividerPointerId = ref<number | null>(null);
const dragStartX = ref(0);
const dragStartWidth = ref(0);
const previewFrameWidth = ref(0);
let previewFrameMeasureFrame: number | null = null;
const isDividerResizeActive = computed(
    () => pendingDividerDrag.value || isDraggingDivider.value,
);

const beforeUnloadHandler = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue =
        "You have unsaved changes. Are you sure you want to leave?";
};

const applyBeforeUnload = (enabled: boolean) => {
    if (!import.meta.client) {
        return;
    }

    if (enabled) {
        window.addEventListener("beforeunload", beforeUnloadHandler);
    } else {
        window.removeEventListener("beforeunload", beforeUnloadHandler);
    }
};

// CouchFusion control-plane bridge: inert unless this builder runs framed by the
// control plane in a dev session (see docs/couchfusion-control-plane-bridge.md).
const controlPlaneBridge = useControlPlaneBridge();
let stopControlPlaneReloadHandler: (() => void) | null = null;

const setUnsavedState = (value: boolean) => {
    if (hasUnsavedChanges.value === value) {
        return;
    }
    hasUnsavedChanges.value = value;
    applyBeforeUnload(value);
    controlPlaneBridge.setDirty(value);
};

/**
 * Reload requested by the control plane (after a component was added or removed).
 * Clean editor: reload. Unsaved changes: ask first; on confirm drop the unload guard so
 * the browser does not prompt a second time.
 */
const handleControlPlaneReload = (request: { dirty: boolean }): boolean => {
    if (!request.dirty && !hasUnsavedChanges.value) {
        return true;
    }
    const confirmed = window.confirm(
        "The component list changed. Reload the builder now? Unsaved changes will be lost.",
    );
    if (confirmed) {
        applyBeforeUnload(false);
    }
    return confirmed;
};

const builderBasePath = computed(() => {
    const currentPath = route.path || "/builder";
    const cleaned = currentPath.split("?")[0].split("#")[0];
    const segments = cleaned.split("/").filter(Boolean);
    const baseSegment = segments[0] ?? "builder";
    return baseSegment === "k" ? "/k" : "/builder";
});

const MIN_SIDEBAR_WIDTH = 320;
const MIN_PREVIEW_WIDTH = 320;
const DRAG_ACTIVATION_THRESHOLD = 3;
const SIDEBAR_STORAGE_KEY = "inline-live-editor-sidebar-width";

const resolveBaseCandidates = () => {
    if (
        typeof props.previewBaseUrl === "string" &&
        props.previewBaseUrl.trim()
    ) {
        return props.previewBaseUrl.trim();
    }
    const configUrl =
        runtimeConfig.public?.siteUrl || runtimeConfig.public?.siteURL;
    if (typeof configUrl === "string" && configUrl.trim()) {
        return configUrl.trim();
    }
    if (typeof window !== "undefined" && window.location?.origin) {
        return window.location.origin;
    }
    return "";
};

const measurePreviewChromeWidth = (): number => {
    if (typeof window === "undefined") {
        return 0;
    }

    const frameRect = previewFrameRef.value?.getBoundingClientRect();
    if (!frameRect) {
        return dividerRef.value?.getBoundingClientRect().width ?? 0;
    }

    return Math.max(
        0,
        Math.round(window.innerWidth - frameRect.width - sidebarWidth.value),
    );
};

const clampSidebarWidth = (value: number): number => {
    const min = MIN_SIDEBAR_WIDTH;
    let max = min;

    if (typeof window !== "undefined") {
        const occupiedPreviewChromeWidth = measurePreviewChromeWidth();
        const viewportCap =
            window.innerWidth - MIN_PREVIEW_WIDTH - occupiedPreviewChromeWidth;
        if (Number.isFinite(viewportCap)) {
            max = Math.max(min, viewportCap);
        }
    }

    return Math.min(Math.max(value, min), max);
};

const fallbackPreviewFrameWidth = (): number => {
    if (typeof window === "undefined") {
        return 0;
    }
    const dividerWidth = dividerRef.value?.getBoundingClientRect().width ?? 0;
    return Math.max(
        0,
        Math.round(window.innerWidth - sidebarWidth.value - dividerWidth),
    );
};

const previewFrameWidthLabel = computed(() => {
    const width = previewFrameWidth.value > 0
        ? previewFrameWidth.value
        : fallbackPreviewFrameWidth();
    return `${Math.max(0, Math.round(width))}px`;
});

const updatePreviewFrameSizeLabel = () => {
    if (typeof window === "undefined") {
        return;
    }

    if (previewFrameMeasureFrame !== null) {
        window.cancelAnimationFrame(previewFrameMeasureFrame);
    }

    previewFrameMeasureFrame = window.requestAnimationFrame(() => {
        previewFrameMeasureFrame = null;
        const rect = previewFrameRef.value?.getBoundingClientRect();
        previewFrameWidth.value = rect
            ? Math.max(0, Math.round(rect.width))
            : fallbackPreviewFrameWidth();
    });
};

const applySidebarConstraints = () => {
    sidebarWidth.value = clampSidebarWidth(sidebarWidth.value);
    if (isDividerResizeActive.value) {
        updatePreviewFrameSizeLabel();
    }
};

const loadStoredSidebarWidth = (): number | null => {
    if (typeof window === "undefined") {
        return null;
    }

    try {
        const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
        if (!raw) {
            return null;
        }
        const parsed = Number.parseInt(raw, 10);
        if (!Number.isFinite(parsed)) {
            return null;
        }
        return clampSidebarWidth(parsed);
    } catch (error) {
        console.debug(
            "[inline-live-editor] failed to read sidebar width",
            error,
        );
        return null;
    }
};

const persistSidebarWidth = (value: number) => {
    if (typeof window === "undefined") {
        return;
    }

    try {
        window.localStorage.setItem(
            SIDEBAR_STORAGE_KEY,
            String(Math.round(value)),
        );
    } catch (error) {
        console.debug(
            "[inline-live-editor] failed to persist sidebar width",
            error,
        );
    }
};

const previewUrl = computed(() => {
    if (!resolvedBaseUrl.value) {
        return "";
    }

    try {
        const url = new URL(previewPath.value || "/", resolvedBaseUrl.value);
        url.searchParams.set("inline-preview", "1");
        url.searchParams.set(
            "preview-motion",
            previewForceMotion.value ? "force" : "reduce",
        );
        url.searchParams.set("_ts", cacheBuster.value.toString());
        console.debug(
            "[inline-live-editor] resolved preview url",
            url.toString(),
        );
        return url.toString();
    } catch (error) {
        console.error("Failed to resolve inline preview URL:", error);
        return "";
    }
});

const previewOrigin = computed(() => {
    if (!previewUrl.value) {
        return "*";
    }
    try {
        const parsed = new URL(previewUrl.value);
        return parsed.origin;
    } catch {
        return "*";
    }
});

const getClonedDocument = (
    document: MinimalContentDocument,
): MinimalContentDocument => {
    if (typeof structuredClone === "function") {
        try {
            return structuredClone(document);
        } catch {}
    }
    return JSON.parse(JSON.stringify(document)) as MinimalContentDocument;
};

type PreviewArm = "A" | "B";
type ExperimentPreview = { experiment: ContentExperiment; bodies: Record<PreviewArm, MinimalContentDocument["body"]> };
const previewRun = shallowRef<ExperimentPreview | null>(null);
const previewMode = ref<PreviewArm | "Draft">("Draft");
const experimentPreviewError = ref("");
let experimentRequest = 0;
let previewTarget = "";

/** Read the frozen versions through the editor session, independently of public visitor assignment. */
async function loadExperimentPreview(target: { path: string; locale: string } | null) {
    const request = ++experimentRequest;
    const key = JSON.stringify(target ? [target.path, target.locale] : null);
    experimentPreviewError.value = "";
    if (key !== previewTarget) {
        previewRun.value = null;
        previewMode.value = "Draft";
        previewTarget = key;
    }
    if (!target) return;
    try {
        const { run } = await $fetch<{ run: ExperimentPreview | null }>("/api/content/experiment", {
            query: { path: target.path, locale: target.locale, view: "preview" },
        });
        if (request !== experimentRequest) return;
        const activeRun = run?.experiment.active ? run : null;
        if (!activeRun || activeRun.experiment.id !== previewRun.value?.experiment.id) previewMode.value = "Draft";
        previewRun.value = activeRun;
        sendLiveUpdate();
    } catch {
        if (request !== experimentRequest) return;
        previewRun.value = null;
        previewMode.value = "Draft";
        experimentPreviewError.value = "Could not load the A/B preview.";
        sendLiveUpdate();
    }
}
function switchPreview(mode: PreviewArm | "Draft") {
    previewMode.value = mode;
    sendLiveUpdate();
}

const getPreviewPayload = (): MinimalContentDocument | null => {
    const draft = latestPreviewDocument.value ?? latestDocument.value;
    const mode = previewMode.value;
    return draft && previewRun.value && mode !== "Draft" ? { ...draft, body: previewRun.value.bodies[mode] } : draft;
};

const canPostToPreview = (): boolean => {
    return Boolean(
        iframeRef.value?.contentWindow &&
            isIframeReady.value &&
            isPreviewClientReady.value,
    );
};

const postLiveUpdate = (document: MinimalContentDocument) => {
    if (!iframeRef.value?.contentWindow) {
        return;
    }

    const normalizedPath = resolveContentPreviewPath(
        document.path ?? activePath.value,
    );
    const cloned = getClonedDocument({
        ...document,
        path: normalizedPath,
    });
    const locale = selectedSummary.value?.localization?.locale ?? null;

    console.debug("[inline-live-editor] sending live update", {
        path: normalizedPath,
        locale,
        document: cloned,
    });

    iframeRef.value.contentWindow.postMessage(
        {
            type: "live_updates",
            payload: {
                path: normalizedPath,
                locale,
                document: cloned,
            },
        },
        previewOrigin.value,
    );
};

const postFontPreview = (payload: InlineFontPreviewPayload) => {
    if (!iframeRef.value?.contentWindow) {
        return;
    }

    const normalizedPayload = normalizeFontPreviewPayload(payload);
    if (!normalizedPayload) {
        return;
    }

    iframeRef.value.contentWindow.postMessage(
        {
            type: "builder_font_preview",
            payload: normalizedPayload,
        },
        previewOrigin.value,
    );
};

const postThemePreview = (payload: InlineThemePreviewPayload) => {
    if (!iframeRef.value?.contentWindow) {
        return;
    }

    const normalizedPayload = normalizeThemePreviewPayload(payload);
    if (!normalizedPayload) {
        return;
    }

    iframeRef.value.contentWindow.postMessage(
        {
            type: "builder_theme_preview",
            payload: normalizedPayload,
        },
        previewOrigin.value,
    );
};

const postFocusMessage = (
    uid: string,
    path: string,
    mode: "flash" | "lock" | "clear" = "flash",
    propPath = "",
    scrollBlock?: ScrollLogicalPosition,
    forceScroll = false,
) => {
    if (!iframeRef.value?.contentWindow) {
        return;
    }

    iframeRef.value.contentWindow.postMessage(
        {
            type: "builder_focus",
            payload: {
                path: resolveContentPreviewPath(path),
                uid,
                mode,
                propPath,
                scrollBlock,
                forceScroll,
            },
        },
        previewOrigin.value,
    );
};

const postPreviewSection = (event: Event) => {
    const detail = (event as CustomEvent<{ uid?: string; sectionId?: string }>).detail;
    if (!iframeRef.value?.contentWindow || !detail?.sectionId) return;
    iframeRef.value.contentWindow.postMessage({ type: "builder_preview_section", payload: detail }, previewOrigin.value);
};

const flushPendingPreviewMessages = () => {
    if (!canPostToPreview()) {
        return;
    }

    if (pendingLiveUpdate.value) {
        const payload = getPreviewPayload();
        pendingLiveUpdate.value = false;
        if (payload) {
            postLiveUpdate(payload);
        }
    }

    if (pendingFontPreview.value) {
        pendingFontPreview.value = false;
        if (latestFontPreview.value) {
            postFontPreview(latestFontPreview.value);
        }
    }

    if (pendingThemePreview.value) {
        pendingThemePreview.value = false;
        if (latestThemePreview.value) {
            postThemePreview(latestThemePreview.value);
        }
    }

    if (pendingFocusTarget.value) {
        const target = pendingFocusTarget.value;
        pendingFocusTarget.value = null;
        postFocusMessage(
            target.uid,
            resolveContentPreviewPath(target.path || activePath.value),
            target.mode ?? "flash",
            target.propPath ?? "",
            target.scrollBlock,
            target.forceScroll === true,
        );
    }

    postMotionPreference();
};

const postMotionPreference = () => {
    if (!iframeRef.value?.contentWindow) {
        return;
    }

    iframeRef.value.contentWindow.postMessage(
        {
            type: "builder_motion_preference",
            payload: {
                mode: previewForceMotion.value ? "force" : "reduce",
            },
        },
        previewOrigin.value,
    );
};

const sendLiveUpdate = (document?: MinimalContentDocument | null) => {
    const sourceDocument = document ?? getPreviewPayload();
    if (!sourceDocument) {
        return;
    }

    if (!canPostToPreview()) {
        pendingLiveUpdate.value = true;
        return;
    }
    pendingLiveUpdate.value = false;
    postLiveUpdate(sourceDocument);
};

const sendFontPreview = (payload?: InlineFontPreviewPayload | null) => {
    const source = normalizeFontPreviewPayload(payload ?? latestFontPreview.value);
    if (!source) {
        return;
    }

    if (!canPostToPreview()) {
        pendingFontPreview.value = true;
        return;
    }

    pendingFontPreview.value = false;
    postFontPreview(source);
};

const sendThemePreview = (payload?: InlineThemePreviewPayload | null) => {
    const source = normalizeThemePreviewPayload(payload ?? latestThemePreview.value);
    if (!source) {
        return;
    }

    if (!canPostToPreview()) {
        pendingThemePreview.value = true;
        return;
    }

    pendingThemePreview.value = false;
    postThemePreview(source);
};

const sendFocusMessage = (
    uid: string,
    path: string,
    mode: "flash" | "lock" | "clear" = "flash",
    propPath = "",
    scrollBlock?: ScrollLogicalPosition,
    forceScroll = false,
) => {
    if (!canPostToPreview()) {
        pendingFocusTarget.value = {
            uid,
            path,
            mode,
            propPath,
            scrollBlock,
            forceScroll,
        };
        return;
    }

    pendingFocusTarget.value = null;
    postFocusMessage(uid, path, mode, propPath, scrollBlock, forceScroll);
};

const handlePageSelected = (summary: ContentPageSummary | null) => {
    selectedSummary.value = summary;
    if (!summary) {
        setUnsavedState(false);
        return;
    }

    const normalizedPath = normalizePagePath(summary.path);
    if (activePath.value !== normalizedPath) {
        activePath.value = normalizedPath;
        isIframeReady.value = false;
        isPreviewClientReady.value = false;
    }
    setUnsavedState(false);
};

const handleDocumentChange = (document: MinimalContentDocument) => {
    const normalized = getClonedDocument(document);
    normalized.path = normalizePagePath(normalized.path ?? activePath.value);
    latestDocument.value = normalized;
    console.debug("[inline-live-editor] document change", normalized);
    if (activePath.value !== normalized.path) {
        activePath.value = normalized.path;
        isIframeReady.value = false;
        isPreviewClientReady.value = false;
    }
    sendLiveUpdate();
};

const handlePreviewDocumentChange = (document: MinimalContentDocument) => {
    const normalized = getClonedDocument(document);
    normalized.path = normalizePagePath(normalized.path ?? activePath.value);
    latestPreviewDocument.value = normalized;
    if (activePath.value !== normalized.path) {
        activePath.value = normalized.path;
        isIframeReady.value = false;
        isPreviewClientReady.value = false;
    }
    sendLiveUpdate();
};

const handleFontPreviewChange = (payload: InlineFontPreviewPayload) => {
    latestFontPreview.value = normalizeFontPreviewPayload(payload);
    sendFontPreview();
};

const handleThemePreviewChange = (payload: InlineThemePreviewPayload) => {
    latestThemePreview.value = normalizeThemePreviewPayload(payload);
    sendThemePreview();
};

const handleNodeFocus = (payload: {
    uid?: string;
    path?: string;
    mode?: "flash" | "lock" | "clear";
    propPath?: string;
    propKey?: string;
    scrollBlock?: ScrollLogicalPosition;
    forceScroll?: boolean;
} | Event) => {
    if (!payload || typeof payload !== "object" || payload instanceof Event) {
        return;
    }

    const normalizedPath = normalizePagePath(
        payload.path || activePath.value || "/",
    );
    const previewTargetPath = resolveContentPreviewPath(normalizedPath);
    if (activePath.value !== normalizedPath) {
        activePath.value = normalizedPath;
        isIframeReady.value = false;
        isPreviewClientReady.value = false;
    }
    if (typeof payload.uid !== "string") {
        return;
    }

    sendFocusMessage(
        payload.uid,
        previewTargetPath,
        payload.mode ?? "flash",
        payload.propPath ?? payload.propKey ?? "",
        payload.scrollBlock,
        payload.forceScroll === true,
    );
};

const handleSaveSuccess = () => {
    setUnsavedState(false);
};

const handleUnsavedStateChange = (value: boolean) => {
    setUnsavedState(value);
};

const stopDividerDrag = (event?: PointerEvent) => {
    if (
        dividerPointerId.value !== null &&
        event &&
        event.pointerId !== dividerPointerId.value
    ) {
        return;
    }

    if (dividerPointerId.value !== null && dividerRef.value) {
        try {
            if (dividerRef.value.hasPointerCapture(dividerPointerId.value)) {
                dividerRef.value.releasePointerCapture(dividerPointerId.value);
            }
        } catch (error) {
            console.debug(
                "[inline-live-editor] releasePointerCapture failed",
                error,
            );
        }
    }

    dividerPointerId.value = null;
    pendingDividerDrag.value = false;
    isDraggingDivider.value = false;
    window.removeEventListener("pointermove", handleDividerDrag);
    window.removeEventListener("pointerup", stopDividerDrag);
    window.removeEventListener("pointercancel", stopDividerDrag);
};

const handleDividerDrag = (event: PointerEvent) => {
    if (dividerPointerId.value !== event.pointerId) {
        return;
    }

    const delta = event.clientX - dragStartX.value;

    if (pendingDividerDrag.value) {
        if (Math.abs(delta) < DRAG_ACTIVATION_THRESHOLD) {
            return;
        }
        pendingDividerDrag.value = false;
        isDraggingDivider.value = true;
        updatePreviewFrameSizeLabel();
    }

    if (!isDraggingDivider.value) {
        return;
    }

    event.preventDefault();
    sidebarWidth.value = clampSidebarWidth(dragStartWidth.value + delta);
    updatePreviewFrameSizeLabel();
};

const beginDividerDrag = (event: PointerEvent) => {
    const isPrimaryMouse = event.pointerType === "mouse" && event.button === 0;
    const isTouchOrPen =
        event.pointerType === "touch" || event.pointerType === "pen";

    if (!isPrimaryMouse && !isTouchOrPen) {
        return;
    }

    event.preventDefault();

    dividerPointerId.value = event.pointerId;
    pendingDividerDrag.value = true;
    dragStartX.value = event.clientX;
    dragStartWidth.value = sidebarWidth.value;
    updatePreviewFrameSizeLabel();

    if (dividerRef.value) {
        try {
            dividerRef.value.setPointerCapture(event.pointerId);
        } catch (error) {
            console.debug(
                "[inline-live-editor] setPointerCapture failed",
                error,
            );
        }
    }

    window.addEventListener("pointermove", handleDividerDrag, {
        passive: false,
    });
    window.addEventListener("pointerup", stopDividerDrag, { passive: true });
    window.addEventListener("pointercancel", stopDividerDrag, {
        passive: true,
    });
};

const handleIframeLoad = () => {
    isIframeReady.value = true;
    pendingLiveUpdate.value = true;
    if (latestFontPreview.value) {
        pendingFontPreview.value = true;
    }
    if (latestThemePreview.value) {
        pendingThemePreview.value = true;
    }
};

const isInlinePreviewPropClickMessage = (
    value: unknown,
): value is { type: "content_inline_prop_click"; payload: InlinePreviewPropClickPayload } => {
    if (!value || typeof value !== "object") {
        return false;
    }
    const candidate = value as Record<string, unknown>;
    if (candidate.type !== "content_inline_prop_click") {
        return false;
    }
    const payload = candidate.payload;
    if (!payload || typeof payload !== "object") {
        return false;
    }
    const sectionId = (payload as Record<string, unknown>).sectionId;
    const hint = (payload as Record<string, unknown>).hint;
    if (
        sectionId !== undefined &&
        sectionId !== null &&
        typeof sectionId !== "string"
    ) {
        return false;
    }
    if (hint !== undefined && hint !== null && typeof hint !== "object") {
        return false;
    }
    return (
        typeof (payload as Record<string, unknown>).uid === "string" &&
        typeof (payload as Record<string, unknown>).path === "string" &&
        typeof (payload as Record<string, unknown>).propPath === "string"
    );
};

const handlePreviewPropClick = (payload: InlinePreviewPropClickPayload) => {
    if (previewMode.value !== "Draft") return;
    const normalizedPath = normalizePagePath(payload.path || activePath.value || "/");
    const previewTargetPath = resolveContentPreviewPath(normalizedPath);
    if (activePath.value !== normalizedPath) {
        activePath.value = normalizedPath;
    }

    sendFocusMessage(payload.uid, previewTargetPath, "lock", payload.propPath);
    const workbench = workbenchRef.value as WorkbenchComponentInstance | null;
    const directMethod = workbench?.focusPropFromPreview;
    if (typeof directMethod === "function") {
        directMethod({
            uid: payload.uid,
            path: normalizedPath,
            propPath: payload.propPath,
            sectionId: payload.sectionId,
            hint: payload.hint,
        });
        return;
    }

    const exposedMethod = workbench?.$?.exposed?.focusPropFromPreview;
    if (typeof exposedMethod === "function") {
        exposedMethod({
            uid: payload.uid,
            path: normalizedPath,
            propPath: payload.propPath,
            sectionId: payload.sectionId,
            hint: payload.hint,
        });
    }
};

const handlePreviewMessage = (event: MessageEvent) => {
    const iframeWindow = iframeRef.value?.contentWindow;
    if (!iframeWindow || event.source !== iframeWindow) {
        return;
    }

    const expectedOrigin = previewOrigin.value;
    if (expectedOrigin !== "*" && event.origin !== expectedOrigin) {
        return;
    }

    const data = event.data;
    if (!data || typeof data !== "object") {
        return;
    }

    if ((data as { type?: string }).type === "content_inline_preview_ready") {
        isPreviewClientReady.value = true;
        pendingLiveUpdate.value = true;
        if (latestFontPreview.value) {
            pendingFontPreview.value = true;
        }
        if (latestThemePreview.value) {
            pendingThemePreview.value = true;
        }
        nextTick(() => {
            flushPendingPreviewMessages();
        });
        return;
    }

    if (isInlinePreviewPropClickMessage(data)) {
        handlePreviewPropClick(data.payload);
    }
};

const handlePreviewMotionChange = (payload: {
    forceMotion: boolean;
    mediaPreference: "reduce" | "no-preference";
}) => {
    previewForceMotion.value = Boolean(payload.forceMotion);
    postMotionPreference();
};

watch(
    () => props.previewBaseUrl,
    () => {
        const candidate = resolveBaseCandidates();
        if (candidate) {
            console.debug("[inline-live-editor] previewBaseUrl updated", {
                prop: props.previewBaseUrl,
                resolved: candidate,
            });
            resolvedBaseUrl.value = candidate;
            console.debug(
                "[inline-live-editor] resolvedBaseUrl now",
                resolvedBaseUrl.value,
            );
        }
    },
    { immediate: true },
);

const normaliseBuilderTarget = (path: string): string => {
    if (!path || path === "/") {
        return "";
    }
    return path.replace(/^\/+/, "");
};

const syncRouteToActivePath = (
    nextPath: string,
    previousPath: string | null,
) => {
    if (!import.meta.client) {
        return;
    }
    if (!nextPath || nextPath === previousPath) {
        return;
    }

    const normalised = normaliseBuilderTarget(nextPath);
    const targetPath = normalised
        ? `${builderBasePath.value}/${normalised}`
        : `${builderBasePath.value}/`;

    const current =
        window.location.pathname +
        window.location.search +
        window.location.hash;

    if (current === targetPath) {
        return;
    }

    try {
        window.history.pushState(null, "", targetPath);
    } catch (error) {
        console.error(
            "[inline-live-editor] failed to update builder history path:",
            error,
        );
    }
};

watch(
    () => activePath.value,
    (nextPath, previousPath) => {
        cacheBuster.value = Date.now();
        syncRouteToActivePath(nextPath, previousPath ?? null);
    },
);

watch(
    () => previewForceMotion.value,
    () => {
        postMotionPreference();
    },
);

watch(
    () => initialPath.value,
    (nextPath, previousPath) => {
        if (!nextPath || nextPath === previousPath) {
            return;
        }

        activePath.value = nextPath;
        latestDocument.value = null;
        selectedSummary.value = null;
        isIframeReady.value = false;
        isPreviewClientReady.value = false;
        pendingLiveUpdate.value = false;
        pendingFocusTarget.value = null;
        pendingFontPreview.value = false;
        pendingThemePreview.value = false;
        workbenchInstanceKey.value += 1;
        setUnsavedState(false);
    },
);

onMounted(() => {
    window.addEventListener("message", handlePreviewMessage);
    window.addEventListener("content:preview-section", postPreviewSection);

    if (typeof window !== "undefined") {
        const stored = loadStoredSidebarWidth();
        if (stored !== null) {
            sidebarWidth.value = stored;
        }
    }

    if (!resolvedBaseUrl.value) {
        resolvedBaseUrl.value = resolveBaseCandidates();
    }
    isClientReady.value = true;
    // Ends the dev loading overlay (runtime/dev-preload/client.js); harmless in production.
    (window as Window & { __cfBuilderReady?: boolean }).__cfBuilderReady = true;
    window.dispatchEvent(new Event("cf:builder-ready"));
    applySidebarConstraints();
    if (typeof window !== "undefined") {
        window.addEventListener("resize", applySidebarConstraints, {
            passive: true,
        });
    }

    stopControlPlaneReloadHandler = controlPlaneBridge.onReloadRequest(
        handleControlPlaneReload,
    );
    controlPlaneBridge.setDirty(hasUnsavedChanges.value);
    controlPlaneBridge.start({ builder: true });
});

onBeforeUnmount(() => {
    stopControlPlaneReloadHandler?.();
    stopControlPlaneReloadHandler = null;
    applyBeforeUnload(false);
    stopDividerDrag();
    if (typeof window !== "undefined" && previewFrameMeasureFrame !== null) {
        window.cancelAnimationFrame(previewFrameMeasureFrame);
        previewFrameMeasureFrame = null;
    }
    window.removeEventListener("message", handlePreviewMessage);
    window.removeEventListener("content:preview-section", postPreviewSection);
    if (typeof window !== "undefined") {
        window.removeEventListener("resize", applySidebarConstraints);
    }
});

watch(
    () => sidebarWidth.value,
    (value, previous) => {
        if (typeof value !== "number" || value === previous) {
            return;
        }
        persistSidebarWidth(value);
        if (isDividerResizeActive.value) {
            updatePreviewFrameSizeLabel();
        }
    },
);

onBeforeRouteLeave(() => {
    if (!hasUnsavedChanges.value) {
        return;
    }

    if (typeof window !== "undefined") {
        const shouldLeave = window.confirm(
            "You have unsaved changes. Leave without saving?",
        );
        if (!shouldLeave) {
            return false;
        }
    }

    setUnsavedState(false);
});
</script>

<template>
    <div
        class="inline-live-editor"
        :class="{ 'inline-live-editor--dragging': isDraggingDivider }"
        :style="{
            '--inline-sidebar-width': `${sidebarWidth}px`,
        }"
    >
        <div
            v-if="isDividerResizeActive"
            class="inline-live-editor__resize-label"
            aria-live="polite"
        >
            Preview {{ previewFrameWidthLabel }}
        </div>

        <section class="inline-live-editor__sidebar">
            <ContentAdminWorkbench
                ref="workbenchRef"
                :key="workbenchInstanceKey"
                class="inline-live-editor__workbench"
                v-bind="workbenchProps"
                :initial-path="initialPath"
                :auto-select-first="false"
                :hide-preview="true"
                @experiment-context="loadExperimentPreview"
                @page-selected="handlePageSelected"
                @document-change="handleDocumentChange"
                @document-preview-change="handlePreviewDocumentChange"
                @font-preview-change="handleFontPreviewChange"
                @theme-preview-change="handleThemePreviewChange"
                @preview-motion-change="handlePreviewMotionChange"
                @node-focus="handleNodeFocus"
                @save-success="handleSaveSuccess"
                @unsaved-state-change="handleUnsavedStateChange"
            />
        </section>

        <div
            class="inline-live-editor__divider"
            role="separator"
            aria-orientation="vertical"
            tabindex="0"
            ref="dividerRef"
            @pointerdown="beginDividerDrag"
        ></div>

        <section class="inline-live-editor__preview">
            <div v-if="previewRun" class="experiment-switch">
                <div><strong>{{ previewRun.experiment.name }}</strong><span>Running A/B test</span></div>
                <div role="group" aria-label="Version to preview">
                    <button v-for="mode in (['Draft', 'A', 'B'] as const)" :key="mode" type="button" :aria-pressed="previewMode === mode" @click="switchPreview(mode)">
                        {{ mode === "Draft" ? "Page editor" : "Preview " + mode }}
                    </button>
                </div>
            </div>
            <p v-if="experimentPreviewError" role="status">{{ experimentPreviewError }}</p>
            <div
                ref="previewFrameRef"
                class="inline-live-editor__preview-frame"
            >
                <iframe
                    v-if="isClientReady && previewUrl"
                    ref="iframeRef"
                    :src="previewUrl"
                    :title="iframeTitle || 'Inline preview'"
                    @load="handleIframeLoad"
                />
                <div v-else-if="!isClientReady" class="inline-live-editor__preview-placeholder">
                    Loading the editor…
                </div>
                <div v-else class="inline-live-editor__preview-placeholder">
                    Unable to determine preview URL. Configure `public.siteUrl`
                    or pass `preview-base-url`.
                </div>
            </div>
        </section>
    </div>
</template>

<style scoped>
.experiment-switch { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.6rem; padding:.6rem 1rem; background:#f8fafc; color:#15233e; }
.experiment-switch span { display:block; font-size:.8rem; }
.experiment-switch button { border:1px solid #a9b8cb; background:white; color:#223048; padding:.38rem .65rem; border-radius:.35rem; margin-right:.2rem; cursor:pointer; }
.experiment-switch button[aria-pressed="true"] { background:#204dbe; color:white; border-color:#204dbe; }

.inline-live-editor {
    --inline-sidebar-width: 630px;
    display: grid;
    grid-template-columns: var(--inline-sidebar-width) minmax(4px, 8px) 1fr;
    gap: 0;
    width: 100vw;
    height: 100vh;
}

.inline-live-editor__sidebar {
    overflow-y: auto;
    overflow-x: hidden;
    box-sizing: border-box;
    background-color: #f8fafc;
}

.inline-live-editor__divider {
    position: relative;
    cursor: col-resize;
    display: flex;
    align-items: center;
    justify-content: center;
    user-select: none;
    touch-action: none;
}

.inline-live-editor__divider::before {
    content: "";
    width: 3px;
    height: 100%;
    background-color: rgba(71, 85, 105, 0.35);
    transition: background-color 0.2s ease;
}

.inline-live-editor--dragging .inline-live-editor__divider::before,
.inline-live-editor__divider:focus-visible::before,
.inline-live-editor__divider:hover::before {
    background-color: rgba(37, 99, 235, 0.6);
}

.inline-live-editor__workbench {
    width: 100%;
    min-width: 0;
    max-width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
}

.inline-live-editor__resize-label {
    position: fixed;
    top: 12px;
    right: 12px;
    z-index: 10000;
    padding: 0.35rem 0.55rem;
    border: 1px solid rgba(147, 197, 253, 0.45);
    border-radius: 0.45rem;
    background: rgba(15, 23, 42, 0.86);
    color: #eff6ff;
    box-shadow: 0 10px 28px rgba(15, 23, 42, 0.26);
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0;
    pointer-events: none;
}

.inline-live-editor__preview {
    position: relative;
    display: flex;
    flex-direction: column;
    background-color: #111827;
}

.inline-live-editor__preview-frame {
    position: relative;
    flex: 1;
}

.inline-live-editor__preview-frame iframe {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: none;
    background-color: #fff;
}

.inline-live-editor__preview-placeholder {
    color: #f9fafb;
    padding: 2rem;
    font-size: 0.95rem;
}

@media (max-width: 1000px) {
    .inline-live-editor {
        grid-template-columns: 1fr;
        height: auto;
        min-height: 100vh;
    }

    .inline-live-editor__sidebar {
        border-right: none;
        border-bottom: 1px solid #e5e7eb;
    }

    .inline-live-editor__divider {
        display: none;
    }

    .inline-live-editor__preview {
        min-height: 480px;
    }
}
</style>
