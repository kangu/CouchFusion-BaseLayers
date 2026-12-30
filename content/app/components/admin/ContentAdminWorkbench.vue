<script setup lang="ts">
import {
    computed,
    defineAsyncComponent,
    nextTick,
    onBeforeUnmount,
    onMounted,
    provide,
    reactive,
    ref,
    shallowRef,
    watch,
    type ComponentPublicInstance,
    type CSSProperties,
} from "vue";
import { storeToRefs } from "pinia";
import { diffExperimentBodies } from "#content/utils/experiment-body-diff";
import { normalizePagePath } from "#content/utils/page";
import {
    buildLocalizedPath,
    setValueAtPath,
    resolveContentI18nConfig,
    resolveContentLocalePath,
} from "#content/utils/i18n";
import { createDocumentFromTree } from "#content/app/utils/contentBuilder";
import type {
    MinimalContentDocument,
    MinimalContentEntry,
} from "#content/app/utils/contentBuilder";
import {
    clonePlain,
    contentIdFromPath,
    contentToMinimalDocument,
    deriveStem,
    minimalToContentDocument,
    normalizeSeoImage,
} from "#content/utils/page-documents";
import type { ContentExperiment } from "#content/types/content-experiment";
import type {
    ContentPageSummary,
    ContentPageHistoryEntry,
} from "#content/types/content-page";
import { useContentPagesStore } from "#content/app/stores/pages";
import { canManageSiteKey } from "#content/app/utils/content-access";
import {
    useLlmTranslations,
    type LlmTranslationLocaleReportEntry,
    type LlmTranslationOverwriteMode,
    type LlmTranslationScopeMode,
    type LlmTranslationTokenUsage,
} from "#content/app/composables/useLlmTranslations";
import { resolveLocaleMeta } from "#content/app/utils/locales-meta";
import type { InlinePreviewPropHint } from "#content/app/utils/inline-preview-prop-path";
import { resolveDocumentSectionName } from "#content/app/utils/pending-document-changes";
import {
    deserializeSaveBarPosition,
    serializeSaveBarPosition,
    type SaveBarPositionBounds,
} from "#content/app/utils/save-bar-position";
import RichTooltip from "../ui/RichTooltip.vue";
const ContentExperimentDialog = defineAsyncComponent(
    () => import("./ContentExperimentDialog.vue"),
);
const BuilderWorkbench = defineAsyncComponent(
    () => import("../builder/Workbench.vue"),
);

type FeedbackLink = {
    label?: string;
    href?: string;
};

type FeedbackHandler = (message: string, link?: FeedbackLink) => void;

type PendingDocumentChange = {
    path: string;
    label: string;
    kind: "added" | "removed" | "changed";
};

const SAVE_BAR_POSITION_STORAGE_KEY = "content-admin-workbench.save-bar-position.v1";

interface FeedbackHandlers {
    success?: FeedbackHandler;
    error?: FeedbackHandler;
}

interface UiConfig {
    createButton: string;
    pageChipActive: string;
    pageChipInactive: string;
    saveButton: string;
    deleteButton: string;
    cancelButton: string;
    modalSaveButton: string;
    modalCancelButton: string;
}

const defaultUi: UiConfig = {
    createButton: "",
    pageChipActive: "",
    pageChipInactive: "",
    saveButton: "",
    deleteButton: "",
    cancelButton: "",
    modalSaveButton: "",
    modalCancelButton: "",
};

const DOCUMENT_CHANGE_LABELS: Record<string, string> = {
    title: "Page title",
    seoTitle: "SEO title",
    seoDescription: "SEO description",
    seoImage: "SEO image",
    description: "Description",
    label: "Label",
    heading: "Heading",
    headline: "Headline",
    body: "Body copy",
    text: "Text",
    href: "Link",
    image: "Image",
};

/** Flattens document leaves so saved and in-progress values can be compared. */
const collectDocumentLeafValues = (
    value: unknown,
    path = "",
    target = new Map<string, string>(),
): Map<string, string> => {
    // Component bodies use a structural diff; the builder derives fixed paths from that body.
    if (path === "body" || path === "meta.contentI18n.fixedBodyPaths") return target;
    if (Array.isArray(value)) {
        if (value.length === 0) {
            target.set(path, "[]");
            return target;
        }

        value.forEach((item, index) =>
            collectDocumentLeafValues(item, `${path}.${index}`, target),
        );
        return target;
    }

    if (value && typeof value === "object") {
        const entries = Object.entries(value as Record<string, unknown>);
        if (entries.length === 0) {
            target.set(path, "{}");
            return target;
        }

        entries.forEach(([key, item]) =>
            collectDocumentLeafValues(item, path ? `${path}.${key}` : key, target),
        );
        return target;
    }

    target.set(path, JSON.stringify(value));
    return target;
};

/** Converts a document leaf path into a compact, editor-facing change label. */
const formatDocumentChangeLabel = (
    path: string,
    currentDocument: unknown,
    savedDocument: unknown,
): string => {
    const parts = path.split(".").filter(Boolean);
    const field = parts.at(-1) ?? "Document";
    const fieldLabel = DOCUMENT_CHANGE_LABELS[field] ?? field.replace(/([A-Z])/g, " $1");
    const sectionIndex = parts.findIndex((part) => /^\d+$/.test(part));

    if (sectionIndex >= 0) {
        const sectionName =
            resolveDocumentSectionName(currentDocument, path) ??
            resolveDocumentSectionName(savedDocument, path);
        if (sectionName) {
            return `${sectionName} · ${fieldLabel}`;
        }
        return `Section ${Number(parts[sectionIndex]) + 1} · ${fieldLabel}`;
    }

    return fieldLabel.charAt(0).toUpperCase() + fieldLabel.slice(1);
};

const props = defineProps<{
    title?: string;
    description?: string;
    autoSelectFirst?: boolean;
    feedback?: FeedbackHandlers;
    confirmDelete?: (page: ContentPageSummary) => boolean | Promise<boolean>;
    ui?: Partial<UiConfig>;
    initialPath?: string | null;
    hidePreview?: boolean;
}>();

const emit = defineEmits<{
    (e: "experiment-context", value: { path: string; locale: string; revision: number } | null): void;
    (e: "page-selected", page: ContentPageSummary | null): void;
    (e: "create-success", page: ContentPageSummary): void;
    (e: "create-error", error: Error): void;
    (e: "save-success", page: ContentPageSummary): void;
    (e: "save-error", error: Error): void;
    (e: "delete-success", page: ContentPageSummary): void;
    (e: "delete-error", error: Error): void;
    (e: "duplicate-success", page: ContentPageSummary): void;
    (e: "duplicate-error", error: Error): void;
    (e: "document-change", document: MinimalContentDocument): void;
    (e: "document-preview-change", document: MinimalContentDocument): void;
    (
        e: "font-preview-change",
        payload: {
            sansFamily: string;
            displayFamily: string;
            cssHrefs: string[];
        },
    ): void;
    (
        e: "theme-preview-change",
        payload: {
            tokens: Record<string, string>;
        },
    ): void;
    (
        e: "preview-motion-change",
        payload: {
            forceMotion: boolean;
            mediaPreference: "reduce" | "no-preference";
        },
    ): void;
    (e: "unsaved-state-change", hasChanges: boolean): void;
    (
        e: "node-focus",
        payload: {
            uid: string;
            path: string;
            mode?: "flash" | "lock" | "clear";
            propKey?: string;
            propPath?: string;
            scrollBlock?: ScrollLogicalPosition;
            forceScroll?: boolean;
        },
    ): void;
}>();

const title = computed(() => props.title ?? "...");
const description = computed(
    () =>
        props.description ??
        "Manage content pages and edit their layout using the builder workbench.",
);
const hidePreview = computed(() => props.hidePreview === true);
const ui = computed<UiConfig>(() => ({ ...defaultUi, ...(props.ui ?? {}) }));
const feedback = computed(() => props.feedback ?? {});
const autoSelectFirst = computed(() => props.autoSelectFirst !== false);
const initialPath = computed(() => {
    if (!props.initialPath) {
        return null;
    }
    return normalizePagePath(props.initialPath);
});

const contentStore = useContentPagesStore();
provide(canManageSiteKey, computed(() => contentStore.canManageSite));
await contentStore.fetchIndex();
const { index: indexState } = storeToRefs(contentStore);
const runtimeConfig = useRuntimeConfig();
const contentI18nConfig = computed(() =>
    resolveContentI18nConfig(
        (runtimeConfig.public?.content?.i18n ?? (import.meta.server ? runtimeConfig.content?.i18n : undefined)),
    ),
);
const initialTarget = computed<{
    basePath: string;
    locale: string;
} | null>(() => {
    const value = initialPath.value;
    if (!value) {
        return null;
    }

    const resolved = resolveContentLocalePath(value, contentI18nConfig.value);
    return {
        basePath: resolved.basePath,
        locale: resolved.locale,
    };
});
const activeLocale = ref(
    initialTarget.value?.locale ?? contentI18nConfig.value.defaultLocale,
);
const availableLocales = computed(() => contentI18nConfig.value.locales);
const translationSourceLocale = ref(activeLocale.value);
const isDefaultActiveLocale = computed(
    () => activeLocale.value === contentI18nConfig.value.defaultLocale,
);
const translationLocaleOptions = computed(() =>
    contentStore.canManageSite
        ? availableLocales.value.filter((locale) => locale !== translationSourceLocale.value)
        : [],
);
const stagedLocaleCount = computed(
    () => Object.keys(stagedDocumentsByLocale.value).length,
);
const hasActiveLocaleStagedDocument = computed(
    () => Boolean(stagedDocumentsByLocale.value[activeLocale.value]),
);

type BuilderWorkbenchInstance = ComponentPublicInstance<{
    getSerializedDocument: () => MinimalContentDocument;
    commitPendingMetadata: () => boolean;
    loadDocument: (doc: MinimalContentDocument | null) => void;
    discardFocusedEditForReload: () => void;
    focusNodeProp: (payload: {
        uid: string;
        propPath: string;
        sectionId?: string;
        hint?: InlinePreviewPropHint;
    }) => void;
    openSiteTypographyPanel: () => void;
    openSiteThemePanel: () => void;
}>;

const pagePickerQuery = ref("");
const isPagePickerOpen = ref(false);
const pagePickerSearchInputRef = ref<HTMLInputElement | null>(null);
const selectedPath = ref<string | null>(null);
const isSelectingPage = ref(false);
const selectionError = ref<string | null>(null);
const hasBootstrappedSelection = ref(false);
const builderSearchQuery = ref("");
const selectedTranslationPointers = ref<string[]>([]);

const builderRef = ref<BuilderWorkbenchInstance | null>(null);
const workbenchRef = ref<HTMLElement | null>(null);
const saveBarRef = ref<HTMLElement | null>(null);
const saveBarStyle = ref<CSSProperties>({});
const isSaveBarPositioned = ref(false);
const saveBarCustomPosition = ref<{ left: number; top: number } | null>(null);
const isSaveBarDragging = ref(false);
const isSaveBarBouncing = ref(false);
const hasRestoredSaveBarPosition = ref(false);
let saveBarResizeObserver: ResizeObserver | null = null;
let saveBarDragPointerId: number | null = null;
let saveBarDragOffset = { left: 0, top: 0 };
let saveBarBounceTimer: number | null = null;
let saveBarSnapTimer: number | null = null;
const isSavePending = ref(false);
const isSaveConfirmed = ref(false);
const isDiscardChangesConfirmOpen = ref(false);
let saveConfirmationTimer: number | null = null;
const isDeletePending = ref(false);
const saveError = ref<string | null>(null);
const lastSavedAt = ref<string | null>(null);
const selectedHistoryId = ref<string | null>(null);
const latestDocument = shallowRef<MinimalContentDocument | null>(null);
const hasUnsavedChanges = ref(false);
const savedSourceBody = shallowRef<MinimalContentDocument["body"] | null>(null);
const lastSavedExperiment = ref<ContentExperiment | null>(null);
const experimentReview = shallowRef<{
    reviewBaseBody: MinimalContentDocument["body"];
    baseBody: MinimalContentDocument["body"];
    editedBody: MinimalContentDocument["body"];
    changes: ReturnType<typeof diffExperimentBodies>;
}>();
const lastSavedSnapshot = ref<string | null>(null);
const forcePreviewMotion = ref(false);
const stagedDocumentsByLocale = ref<Record<string, MinimalContentDocument>>({});
const translationTargetLocales = ref<string[]>([]);
const translationOverwriteMode = ref<LlmTranslationOverwriteMode>("missing");
const translationScopeLabel = ref<string | null>(null);
const pendingTranslationPayload = ref<TranslateScopePayload | null>(null);
const translationConfigError = ref<string | null>(null);
const isTranslationConfigDialogOpen = ref(false);
const isTranslationDialogOpen = ref(false);
const selectedTranslationResultLocale = ref<string | null>(null);
const isPersistAllTranslationsPending = ref(false);
const isTranslationPersistPendingByLocale = ref<Record<string, boolean>>({});
const persistedTranslationLocales = ref<Record<string, string>>({});
const translationDraftValuesByLocale = ref<Record<string, Record<string, string>>>(
    {},
);
const translationDebugByLocale = ref<
    Record<
        string,
        {
            updatedAt: string;
            stagedMinimalDocument: MinimalContentDocument | null;
            persistRequestDocument: Record<string, any> | null;
            persistResponseDocument: Record<string, any> | null;
        }
    >
>({});
const translationNotice = ref<{
    type: "success" | "error";
    message: string;
} | null>(null);
const savedEditorDocument = computed<MinimalContentDocument | null>(() =>
    lastSavedSnapshot.value ? JSON.parse(lastSavedSnapshot.value) : null,
);
const pendingBodyChanges = computed(() => {
    const original = savedEditorDocument.value;
    return original && latestDocument.value
        ? diffExperimentBodies(original.body, latestDocument.value.body)
        : [];
});
const pendingDocumentChanges = computed<PendingDocumentChange[]>(() => {
    if (!latestDocument.value || !lastSavedSnapshot.value) {
        return [];
    }

    try {
        const savedDocument = savedEditorDocument.value;
        const savedValues = collectDocumentLeafValues(savedDocument);
        const currentValues = collectDocumentLeafValues(latestDocument.value);
        const paths = new Set([...savedValues.keys(), ...currentValues.keys()]);

        const metadata = [...paths]
            .filter(
                (path) => {
                    const [rootKey] = path.split(".");
                    return (
                        ![
                            "_id",
                            "_rev",
                            "id",
                            "stem",
                            "createdAt",
                            "updatedAt",
                            "publicationState",
                        ].includes(rootKey ?? "") &&
                        savedValues.get(path) !== currentValues.get(path)
                    );
                },
            )
            .map((path): PendingDocumentChange => ({
                path,
                label: formatDocumentChangeLabel(
                    path,
                    latestDocument.value,
                    savedDocument,
                ),
                kind: savedValues.has(path)
                    ? currentValues.has(path)
                        ? "changed"
                        : "removed"
                    : "added",
            }))
            .sort((left, right) => left.label.localeCompare(right.label));
        return [...metadata, ...pendingBodyChanges.value.map(change => ({
            path: "body",
            label: change.label,
            kind: "changed" as const,
        }))];
    } catch {
        return [];
    }
});
const pendingChangeCount = computed(() => pendingDocumentChanges.value.length);
watch(pendingChangeCount, (count) => {
    if (count === 0) {
        isDiscardChangesConfirmOpen.value = false;
    }
});
const pendingChangeStatus = computed(() => {
    if (isSavePending.value) {
        return `Saving ${pendingChangeCount.value || ""} changes…`.replace(
            "  changes",
            " changes",
        );
    }

    if (pendingChangeCount.value === 0) {
        return "All changes saved";
    }

    return `${pendingChangeCount.value} ${
        pendingChangeCount.value === 1 ? "change" : "changes"
    } ready to save`;
});
const pendingChangeTooltipTitle = computed(() =>
    pendingChangeCount.value === 0
        ? "No pending document changes"
        : `${pendingChangeCount.value} pending ${
              pendingChangeCount.value === 1 ? "change" : "changes"
          }`,
);
const pendingChangeTooltipDescription = computed(() => {
    if (pendingChangeCount.value === 0) {
        return "This document matches its last saved version.";
    }

    const listedChanges = pendingDocumentChanges.value
        .slice(0, 8)
        .map((change) => `• ${change.kind}: ${change.label}`);
    const remaining = pendingChangeCount.value - listedChanges.length;
    if (remaining > 0) {
        listedChanges.push(`• ${remaining} more change${remaining === 1 ? "" : "s"}`);
    }

    return listedChanges.join("\n");
});
const {
    pending: isTranslationPending,
    error: translationError,
    lastResult: translationLastResult,
    runTranslation,
    reset: resetTranslationState,
} = useLlmTranslations();

const isCreateModalOpen = ref(false);
const isCreatingPage = ref(false);
const createPageError = ref<string | null>(null);
const isDuplicateModalOpen = ref(false);
const isDuplicatePending = ref(false);
const duplicatePageError = ref<string | null>(null);
const isRenameUrlPending = ref(false);

const newPageForm = reactive({
    path: "/",
    title: "",
    seoTitle: "",
    seoDescription: "",
    seoImage: "",
    meta: "{}",
});

const duplicatePageForm = reactive({
    path: "/",
    title: "",
    seoTitle: "",
    seoDescription: "",
    seoImage: "",
    meta: "{}",
});

type DuplicateNodeEntry = {
    key: string;
    label: string;
    component: string;
    path: number[];
    selected: boolean;
};

const duplicateNodes = ref<DuplicateNodeEntry[]>([]);
const duplicateSourceDocument = shallowRef<MinimalContentDocument | null>(null);

const hasLoadedInitialDocument = ref(false);
const isHistoryMenuOpen = ref(false);
const isActionsMenuOpen = ref(false);
const isExperimentDialogOpen = ref(false);
const isTranslationMenuOpen = ref(false);
const isInlineTranslationEnabled = ref(false);
const isFocusedEditActive = ref(false);
const focusedEditorNeedsSaveClearance = ref(false);
const historyMenuRef = ref<HTMLElement | null>(null);
const actionsMenuRef = ref<HTMLElement | null>(null);
const translationMenuRef = ref<HTMLElement | null>(null);

watch(isFocusedEditActive, (isActive) => {
    focusedEditorNeedsSaveClearance.value = false;

    if (isActive) {
        closeActionsMenu();
        closeHistoryMenu();

        void nextTick(() => syncSaveBarPosition());
    }
});

const updateUnsavedState = (value: boolean) => {
    if (hasUnsavedChanges.value === value) {
        return;
    }
    hasUnsavedChanges.value = value;
    emit("unsaved-state-change", value);
};

const confirmDiscardUnsavedChanges = async (): Promise<boolean> => {
    if (!hasUnsavedChanges.value) {
        return true;
    }

    if (typeof window === "undefined") {
        return true;
    }

    return window.confirm(
        "You have unsaved changes. Discard them and continue?",
    );
};

const availablePages = computed(() => indexState.value.data);
const totalPagesCount = computed(() => availablePages.value?.length ?? 0);

const selectedSummary = computed<ContentPageSummary | null>(() => {
    if (!selectedPath.value) {
        return null;
    }
    return contentStore.getPage(selectedPath.value, activeLocale.value) ?? null;
});
const canRenameSelectedUrl = computed(
    () =>
        Boolean(selectedSummary.value) &&
        !hasUnsavedChanges.value &&
        !isRenameUrlPending.value &&
        activeLocale.value === contentI18nConfig.value.defaultLocale,
);
const toBasePath = (path: string): string =>
    resolveContentLocalePath(path, contentI18nConfig.value).basePath;
const runningExperiments = ref<ContentExperiment[]>([]);
const runningError = ref("");
const experimentRevision = ref(0);
let inventoryRequest = 0;
async function refreshExperiments() {
    if (!runtimeConfig.public.content?.experiments?.enabled) return;
    const request = ++inventoryRequest;
    try {
        const result = await $fetch<{ experiments: ContentExperiment[] }>("/api/content/experiment", { query: { view: "running" } });
        if (request !== inventoryRequest) return;
        runningExperiments.value = result.experiments;
        runningError.value = "";
        experimentRevision.value++;
    } catch {
        if (request === inventoryRequest) runningError.value = "Could not load running tests.";
    }
}
watch(() => [selectedSummary.value?.path, activeLocale.value, selectedHistoryId.value, experimentRevision.value], () => {
    const path = selectedSummary.value?.path;
    emit("experiment-context", path && !selectedHistoryId.value && runtimeConfig.public.content?.experiments?.enabled
        ? { path: toBasePath(path), locale: activeLocale.value, revision: experimentRevision.value } : null);
}, { immediate: true });
const currentEditedPath = computed(
    () => {
        const rawPath =
            selectedSummary.value?.path ?? latestDocument.value?.path ?? null;

        if (!rawPath) {
            return title.value;
        }

        const resolved = resolveContentLocalePath(
            rawPath,
            contentI18nConfig.value,
        );
        const basePath = resolved.basePath;

        if (activeLocale.value === contentI18nConfig.value.defaultLocale) {
            return basePath;
        }

        return buildLocalizedPath(
            basePath,
            activeLocale.value,
            contentI18nConfig.value,
        );
    },
);

const historyState = computed(() => {
    if (!selectedSummary.value?.path) {
        return null;
    }
    return contentStore.getHistoryState(
        selectedSummary.value.path,
        activeLocale.value,
    );
});

const historyEntries = computed<ContentPageHistoryEntry[]>(
    () => historyState.value?.data ?? [],
);
const isHistoryLoading = computed(() => historyState.value?.pending ?? false);
const historyError = computed(() => historyState.value?.error ?? null);

const isIndexLoading = computed(() => indexState.value.pending);
const indexError = computed(() => indexState.value.error);
const hasPages = computed(() => (availablePages.value?.length ?? 0) > 0);
const lastUpdatedDisplay = computed(() =>
    formatTimestamp(
        selectedSummary.value?.localization?.updatedAtByLocale?.[
            activeLocale.value
        ] ??
            selectedSummary.value?.updatedAt ??
            null,
        lastSavedAt.value,
    ),
);
const pagePickerPageName = computed(() => {
    const title = selectedSummary.value?.title?.trim();
    if (title) {
        return title;
    }

    const documentTitle = latestDocument.value?.title?.trim();
    if (documentTitle) {
        return documentTitle;
    }

    const seoTitle = selectedSummary.value?.seoTitle?.trim();
    if (seoTitle) {
        return seoTitle;
    }

    return currentEditedPath.value;
});
const pagePickerTooltipTitle = computed(
    () => `URL: ${currentEditedPath.value}`,
);
const pagePickerTooltipDescription = computed(
    () =>
        `Page name: ${pagePickerPageName.value}\nUpdated at: ${lastUpdatedDisplay.value || "Never"}`,
);
const missingLocalizedCount = computed(
    () => selectedSummary.value?.localization?.missingLocalizedCount ?? 0,
);
const translationLocaleResults = computed(
    () => translationLastResult.value?.report.localeResults ?? [],
);
const activeTranslationLocaleResult = computed(() => {
    const current = selectedTranslationResultLocale.value;
    if (current) {
        const matched = translationLocaleResults.value.find(
            (entry) => entry.locale === current,
        );
        if (matched) {
            return matched;
        }
    }
    return translationLocaleResults.value[0] ?? null;
});
const hasPersistableTranslationLocales = computed(() =>
    translationLocaleResults.value.some(
        (entry) =>
            entry.status === "ok" &&
            !!stagedDocumentsByLocale.value[entry.locale] &&
            !isLocaleTranslationPersisted(entry.locale),
    ),
);
const translationCompletedAtDisplay = computed(() =>
    formatTimestamp(translationLastResult.value?.report.completedAt ?? null),
);
type TranslationReportTokenUsageSummary = LlmTranslationTokenUsage & {
    localeCount: number;
};
const translationReportTokenUsage = computed<TranslationReportTokenUsageSummary | null>(
    () => {
        let promptTokens = 0;
        let completionTokens = 0;
        let totalTokens = 0;
        let reasoningTokens = 0;
        let cachedPromptTokens = 0;
        let localeCount = 0;

        for (const entry of translationLocaleResults.value) {
            const usage = entry.tokenUsage;
            if (!usage) {
                continue;
            }

            localeCount += 1;
            promptTokens += usage.promptTokens || 0;
            completionTokens += usage.completionTokens || 0;
            totalTokens += usage.totalTokens || 0;
            reasoningTokens += usage.reasoningTokens || 0;
            cachedPromptTokens += usage.cachedPromptTokens || 0;
        }

        if (!localeCount) {
            return null;
        }

        return {
            promptTokens,
            completionTokens,
            totalTokens,
            reasoningTokens: reasoningTokens > 0 ? reasoningTokens : null,
            cachedPromptTokens: cachedPromptTokens > 0 ? cachedPromptTokens : null,
            localeCount,
        };
    },
);
const translationReportTokenUsageText = computed(() =>
    formatTokenUsageSummary(translationReportTokenUsage.value, {
        includeLocaleCount: true,
    }),
);
const activeTranslationLocaleTokenUsageText = computed(() =>
    formatTokenUsageSummary(activeTranslationLocaleResult.value?.tokenUsage ?? null),
);
const translationResultTargetLocales = computed(() =>
    translationLastResult.value?.report.localeResults.map((entry) => entry.locale) ??
    [],
);
const translationModalTitle = computed(() => {
    if (isTranslationPending.value) {
        return "Translation in progress";
    }
    return "Translation report";
});
const translationModalSubtitle = computed(() => {
    const scopeLabel = translationScopeLabel.value?.trim() || "Page";
    const sourceLocale =
        translationLastResult.value?.sourceLocale ?? translationSourceLocale.value;
    const targets = translationResultTargetLocales.value.length
        ? translationResultTargetLocales.value.join(", ")
        : translationTargetLocales.value.length
            ? translationTargetLocales.value.join(", ")
        : "none selected";
    return `Scope: ${scopeLabel}. From ${sourceLocale} to ${targets}.`;
});
const translationConfigModalSubtitle = computed(() => {
    const scopeLabel = pendingTranslationPayload.value?.label?.trim() || "Page";
    return `Scope: ${scopeLabel}. Source locale: ${translationSourceLocale.value}.`;
});
const translationHasDialogContent = computed(
    () =>
        isTranslationPending.value ||
        !!translationNotice.value ||
        !!translationLastResult.value,
);
const selectedHistoryDocument = computed<MinimalContentDocument | null>(() => {
    if (!selectedHistoryId.value) {
        return null;
    }
    const entry = historyEntries.value.find(
        (item) => item.id === selectedHistoryId.value,
    );
    if (!entry) {
        return null;
    }
    return contentToMinimalDocument(entry.document);
});

const selectedDocument = computed<MinimalContentDocument | null>(() => {
    if (selectedHistoryDocument.value) {
        return selectedHistoryDocument.value;
    }

    const staged = stagedDocumentsByLocale.value[activeLocale.value];
    if (staged) {
        return clonePlain(staged);
    }

    return resolveDocument(selectedSummary.value);
});

const filteredPagePickerPages = computed<ContentPageSummary[]>(() => {
    const terms = pagePickerQuery.value
        .split(/\s+/)
        .map((term) => term.trim().toLowerCase())
        .filter(Boolean);
    const pages = availablePages.value ?? [];

    if (!terms.length) {
        return pages;
    }

    return pages.filter((page) => {
        const haystack = [
            page.path,
            page.title ?? "",
            page.seoTitle ?? "",
            page.seoDescription ?? "",
        ]
            .join(" ")
            .toLowerCase();

        return terms.every((term) => haystack.includes(term));
    });
});

watch(
    () => availablePages.value,
    (pages) => {
        if (hasBootstrappedSelection.value) {
            return;
        }
        if (!pages || pages.length === 0) {
            return;
        }

        const target = initialTarget.value?.basePath ?? initialPath.value;
        if (target) {
            const match = pages.find(
                (entry) => normalizePagePath(entry.path) === target,
            );
            if (match) {
                hasBootstrappedSelection.value = true;
                openPageForEditing(match.path);
                return;
            }

            hasBootstrappedSelection.value = true;
            openPageForEditing(target);
            return;
        }

        if (!autoSelectFirst.value) {
            return;
        }

        hasBootstrappedSelection.value = true;
        openPageForEditing(pages[0]!.path);
    },
    { immediate: true },
);

watch(
    () => selectedSummary.value?.path,
    (path) => {
        closeHistoryMenu();
        closeActionsMenu();
        if (!path) {
            emit("page-selected", null);
            return;
        }
        const basePath = toBasePath(path);
        selectedPath.value = basePath;
        selectedHistoryId.value = null;
        emit("page-selected", selectedSummary.value ?? null);
        contentStore
            .fetchHistory(basePath, false, { locale: activeLocale.value })
            .catch(() => {});
    },
);

watch(
    () => translationLocaleOptions.value,
    (options) => {
        const allowed = new Set(options);
        translationTargetLocales.value = translationTargetLocales.value.filter(
            (locale) => allowed.has(locale),
        );
    },
    { immediate: true },
);

watch(
    () => availableLocales.value,
    (locales) => {
        if (locales.includes(translationSourceLocale.value)) {
            return;
        }
        if (locales.includes(activeLocale.value)) {
            translationSourceLocale.value = activeLocale.value;
            return;
        }
        translationSourceLocale.value =
            locales[0] ?? contentI18nConfig.value.defaultLocale;
    },
    { immediate: true },
);

watch(
    () => translationError.value,
    (message) => {
        if (!message) {
            return;
        }
        translationNotice.value = {
            type: "error",
            message,
        };
        isTranslationDialogOpen.value = true;
    },
);

watch(
    () => translationLocaleResults.value.map((entry) => entry.locale),
    (locales) => {
        if (!locales.length) {
            selectedTranslationResultLocale.value = null;
            return;
        }
        if (
            !selectedTranslationResultLocale.value ||
            !locales.includes(selectedTranslationResultLocale.value)
        ) {
            selectedTranslationResultLocale.value = locales[0] ?? null;
        }
    },
    { immediate: true },
);

watch(
    () => translationLastResult.value,
    (result) => {
        if (!result) {
            translationDraftValuesByLocale.value = {};
            return;
        }

        const nextDrafts: Record<string, Record<string, string>> = {};
        for (const entry of result.report.localeResults) {
            if (entry.status !== "ok" || !Array.isArray(entry.translations)) {
                continue;
            }
            nextDrafts[entry.locale] = Object.fromEntries(
                entry.translations
                    .filter(
                        (
                            row,
                        ): row is {
                            key: string;
                            value: string;
                        } =>
                            Boolean(
                                row &&
                                    typeof row.key === "string" &&
                                    typeof row.value === "string",
                            ),
                    )
                    .map((row) => [row.key, row.value]),
            );
        }
        translationDraftValuesByLocale.value = nextDrafts;
    },
    { immediate: true },
);

watch(
    () => activeLocale.value,
    async (nextLocale, previousLocale) => {
        if (!selectedPath.value || nextLocale === previousLocale) {
            return;
        }

        if (hasUnsavedChanges.value) {
            const confirmed = await confirmDiscardUnsavedChanges();
            if (!confirmed) {
                activeLocale.value = previousLocale;
                return;
            }
            updateUnsavedState(false);
            lastSavedSnapshot.value = null;
        }

        await openPageForEditing(selectedPath.value, true);
    },
);

const handleHistoryMenuOutsidePointerDown = (event: PointerEvent) => {
    if (
        !isHistoryMenuOpen.value &&
        !isActionsMenuOpen.value &&
        !isTranslationMenuOpen.value
    ) {
        return;
    }
    const target = event.target as Node | null;
    if (historyMenuRef.value && target && !historyMenuRef.value.contains(target)) {
        closeHistoryMenu();
    }
    if (actionsMenuRef.value && target && !actionsMenuRef.value.contains(target)) {
        closeActionsMenu();
    }
    if (
        translationMenuRef.value &&
        target &&
        !translationMenuRef.value.contains(target)
    ) {
        closeTranslationMenu();
    }
};

const handleHistoryMenuEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
        closeHistoryMenu();
        closeActionsMenu();
        closeTranslationMenu();
    }
};

/** Adds scroll clearance only after the fixed Save bar overlaps focused content. */
const updateFocusedEditorSaveClearance = (): void => {
    if (
        !isFocusedEditActive.value ||
        focusedEditorNeedsSaveClearance.value ||
        !workbenchRef.value ||
        !saveBarRef.value
    ) {
        return;
    }

    const focusedEditorCard = workbenchRef.value.querySelector<HTMLElement>(
        ".builder-focused-editor__card",
    );

    if (!focusedEditorCard) {
        return;
    }

    const cardBounds = focusedEditorCard.getBoundingClientRect();
    const saveBarBounds = saveBarRef.value.getBoundingClientRect();

    if (cardBounds.bottom > saveBarBounds.top) {
        focusedEditorNeedsSaveClearance.value = true;
    }
};

/** Returns the current visible Workbench-safe rectangle for the fixed Save bar. */
const getSaveBarBounds = (): SaveBarPositionBounds | null => {
    if (!saveBarRef.value) {
        return null;
    }

    const saveBarBounds = saveBarRef.value.getBoundingClientRect();
    const sidebarInset = 0;
    const maxLeft = window.innerWidth - saveBarBounds.width;
    const maxTop = window.innerHeight - saveBarBounds.height;

    return {
        minLeft: sidebarInset,
        maxLeft: Math.max(sidebarInset, maxLeft),
        minTop: sidebarInset,
        maxTop: Math.max(sidebarInset, maxTop),
    };
};

/** Saves a custom Save-bar location as ratios so it survives viewport changes. */
const persistSaveBarPosition = (): void => {
    if (
        typeof window === "undefined" ||
        !saveBarCustomPosition.value
    ) {
        return;
    }

    const bounds = getSaveBarBounds();
    if (!bounds) {
        return;
    }

    try {
        window.localStorage.setItem(
            SAVE_BAR_POSITION_STORAGE_KEY,
            JSON.stringify(serializeSaveBarPosition(saveBarCustomPosition.value, bounds)),
        );
    } catch {}
};

/** Restores the custom Save-bar location after client-side measurements are available. */
const restoreSaveBarPosition = (): void => {
    if (typeof window === "undefined" || hasRestoredSaveBarPosition.value) {
        return;
    }

    const bounds = getSaveBarBounds();
    if (!bounds) {
        return;
    }
    hasRestoredSaveBarPosition.value = true;

    try {
        const raw = window.localStorage.getItem(SAVE_BAR_POSITION_STORAGE_KEY);
        if (!raw) {
            return;
        }
        const stored = JSON.parse(raw) as {
            leftRatio?: unknown;
            topRatio?: unknown;
        };
        if (
            typeof stored.leftRatio !== "number" ||
            typeof stored.topRatio !== "number"
        ) {
            window.localStorage.removeItem(SAVE_BAR_POSITION_STORAGE_KEY);
            return;
        }

        saveBarCustomPosition.value = deserializeSaveBarPosition(
            { leftRatio: stored.leftRatio, topRatio: stored.topRatio },
            bounds,
        );
        syncSaveBarPosition();
    } catch {
        window.localStorage.removeItem(SAVE_BAR_POSITION_STORAGE_KEY);
    }
};

/** Clamps a custom Save-bar point to the visible Workbench-safe rectangle. */
const clampSaveBarPosition = (position: { left: number; top: number }) => {
    const bounds = getSaveBarBounds();
    if (!bounds) {
        return position;
    }

    return {
        left: Math.min(Math.max(position.left, bounds.minLeft), bounds.maxLeft),
        top: Math.min(Math.max(position.top, bounds.minTop), bounds.maxTop),
    };
};

/** Returns the measured default fixed position used for snapping and Reset. */
const getDefaultSaveBarPosition = (): { left: number; top: number } | null => {
    if (!workbenchRef.value || !saveBarRef.value) {
        return null;
    }

    const workbenchBounds = workbenchRef.value.getBoundingClientRect();
    const saveBarBounds = saveBarRef.value.getBoundingClientRect();
    const inset = window.innerWidth <= 640 ? 16 : 24;
    const bottomInset = window.innerWidth <= 640
        ? 16
        : isFocusedEditActive.value
            ? 96
            : 24;

    return clampSaveBarPosition({
        left: Math.max(inset, workbenchBounds.left + inset),
        top: window.innerHeight - bottomInset - saveBarBounds.height,
    });
};

/** Plays the short spring bounce used when the bar returns to its default location. */
const triggerSaveBarBounce = (): void => {
    if (saveBarBounceTimer) {
        clearTimeout(saveBarBounceTimer);
    }
    isSaveBarBouncing.value = false;
    void nextTick(() => {
        isSaveBarBouncing.value = true;
        saveBarBounceTimer = window.setTimeout(() => {
            isSaveBarBouncing.value = false;
            saveBarBounceTimer = null;
        }, 420);
    });
};

/** Snaps a nearby custom Save-bar position back to its default fixed placement. */
const snapSaveBarToDefault = (): void => {
    if (!saveBarCustomPosition.value) {
        return;
    }

    if (saveBarSnapTimer) {
        clearTimeout(saveBarSnapTimer);
    }
    if (typeof window !== "undefined") {
        try {
            window.localStorage.removeItem(SAVE_BAR_POSITION_STORAGE_KEY);
        } catch {}
    }

    const defaultPosition = getDefaultSaveBarPosition();
    if (!defaultPosition) {
        saveBarCustomPosition.value = null;
        syncSaveBarPosition();
        return;
    }

    isSaveBarDragging.value = false;
    saveBarCustomPosition.value = defaultPosition;
    syncSaveBarPosition();
    triggerSaveBarBounce();
    saveBarSnapTimer = window.setTimeout(() => {
        saveBarCustomPosition.value = null;
        syncSaveBarPosition();
        saveBarSnapTimer = null;
    }, 280);
};

/** Snaps the custom Save-bar position home from a double-click on its drag grip. */
const handleSaveBarDragHandleDoubleClick = (event: MouseEvent): void => {
    event.preventDefault();
    snapSaveBarToDefault();
};

/** Updates the floating Save bar from a captured pointer drag. */
const handleSaveBarDragMove = (event: PointerEvent): void => {
    if (saveBarDragPointerId !== event.pointerId) {
        return;
    }

    saveBarCustomPosition.value = clampSaveBarPosition({
        left: event.clientX - saveBarDragOffset.left,
        top: event.clientY - saveBarDragOffset.top,
    });
    syncSaveBarPosition();
};

/** Finishes a Save-bar drag and snaps it home when released near its default. */
const handleSaveBarDragEnd = (event: PointerEvent): void => {
    if (saveBarDragPointerId !== event.pointerId) {
        return;
    }

    saveBarDragPointerId = null;
    isSaveBarDragging.value = false;
    window.removeEventListener("pointermove", handleSaveBarDragMove);
    window.removeEventListener("pointerup", handleSaveBarDragEnd);
    window.removeEventListener("pointercancel", handleSaveBarDragEnd);

    const customPosition = saveBarCustomPosition.value;
    const defaultPosition = getDefaultSaveBarPosition();
    if (
        customPosition &&
        defaultPosition &&
        Math.hypot(
            customPosition.left - defaultPosition.left,
            customPosition.top - defaultPosition.top,
        ) <= 42
    ) {
        snapSaveBarToDefault();
        return;
    }

    persistSaveBarPosition();
};

/** Captures pointer dragging from the dedicated Save-bar grip. */
const handleSaveBarDragStart = (event: PointerEvent): void => {
    if (event.button !== 0 || !saveBarRef.value) {
        return;
    }

    const grip = event.currentTarget as HTMLElement;
    const saveBarBounds = saveBarRef.value.getBoundingClientRect();
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    saveBarDragPointerId = event.pointerId;
    saveBarDragOffset = {
        left: event.clientX - saveBarBounds.left,
        top: event.clientY - saveBarBounds.top,
    };
    isSaveBarDragging.value = true;
    saveBarCustomPosition.value = {
        left: saveBarBounds.left,
        top: saveBarBounds.top,
    };
    window.addEventListener("pointermove", handleSaveBarDragMove);
    window.addEventListener("pointerup", handleSaveBarDragEnd);
    window.addEventListener("pointercancel", handleSaveBarDragEnd);
};

/** Keeps the viewport-fixed save bar aligned with the Workbench or a custom drag point. */
const syncSaveBarPosition = (): void => {
    if (typeof window === "undefined" || !workbenchRef.value) {
        return;
    }

    if (saveBarCustomPosition.value) {
        const position = clampSaveBarPosition(saveBarCustomPosition.value);
        const width = saveBarRef.value?.getBoundingClientRect().width ?? 0;
        saveBarCustomPosition.value = position;
        saveBarStyle.value = {
            left: `${position.left}px`,
            top: `${position.top}px`,
            right: "auto",
            bottom: "auto",
            width: `${width}px`,
        };
        isSaveBarPositioned.value = true;
        void nextTick(updateFocusedEditorSaveClearance);
        return;
    }

    const workbenchBounds = workbenchRef.value.getBoundingClientRect();
    const inset = window.innerWidth <= 640 ? 16 : 24;
    const width = Math.max(0, workbenchBounds.width - inset * 2);

    saveBarStyle.value = {
        left: `${Math.max(inset, workbenchBounds.left + inset)}px`,
        right: "auto",
        width: `${width}px`,
        top: "auto",
        bottom: "",
    };
    isSaveBarPositioned.value = true;

    void nextTick(updateFocusedEditorSaveClearance);
};

/** Starts Save-bar measurement when the asynchronously rendered Workbench mounts. */
watch(
    workbenchRef,
    (workbench) => {
        saveBarResizeObserver?.disconnect();
        saveBarResizeObserver = null;

        if (typeof window === "undefined" || !workbench) {
            isSaveBarPositioned.value = false;
            return;
        }

        void nextTick(() => {
            syncSaveBarPosition();

            requestAnimationFrame(restoreSaveBarPosition);

            if (typeof ResizeObserver !== "undefined" && workbenchRef.value) {
                saveBarResizeObserver = new ResizeObserver(syncSaveBarPosition);
                saveBarResizeObserver.observe(workbenchRef.value);
            }
        });
    },
    { flush: "post" },
);

onMounted(() => {
    if (typeof window === "undefined") {
        return;
    }

    void refreshExperiments();
    window.addEventListener("focus", refreshExperiments);
    window.addEventListener("pointerdown", handleHistoryMenuOutsidePointerDown);
    window.addEventListener("keydown", handleHistoryMenuEscape);
    window.addEventListener("resize", syncSaveBarPosition);
    window.addEventListener("scroll", syncSaveBarPosition, true);

    requestAnimationFrame(() => {
        requestAnimationFrame(restoreSaveBarPosition);
    });

});

onBeforeUnmount(() => {
    if (saveConfirmationTimer) {
        clearTimeout(saveConfirmationTimer);
    }

    if (saveBarBounceTimer) {
        clearTimeout(saveBarBounceTimer);
    }
    if (saveBarSnapTimer) {
        clearTimeout(saveBarSnapTimer);
    }

    saveBarResizeObserver?.disconnect();
    saveBarResizeObserver = null;

    if (typeof window !== "undefined") {
        window.removeEventListener("focus", refreshExperiments);
        inventoryRequest++;
        window.removeEventListener("pointermove", handleSaveBarDragMove);
        window.removeEventListener("pointerup", handleSaveBarDragEnd);
        window.removeEventListener("pointercancel", handleSaveBarDragEnd);
        window.removeEventListener(
            "pointerdown",
            handleHistoryMenuOutsidePointerDown,
        );
        window.removeEventListener("keydown", handleHistoryMenuEscape);
        window.removeEventListener("resize", syncSaveBarPosition);
        window.removeEventListener("scroll", syncSaveBarPosition, true);
    }
});

/** Shows the brief confirmation state after a document save has succeeded. */
const showSaveConfirmedState = (): void => {
    if (saveConfirmationTimer) {
        clearTimeout(saveConfirmationTimer);
    }

    isSaveConfirmed.value = false;
    void nextTick(() => {
        isSaveConfirmed.value = true;
    });
    saveConfirmationTimer = window.setTimeout(() => {
        isSaveConfirmed.value = false;
        saveConfirmationTimer = null;
    }, 1000);
};

function formatTimestamp(
    value: string | null,
    override?: string | null,
): string | null {
    const source = override ?? value;
    if (!source) {
        return null;
    }
    const date = new Date(source);
    if (Number.isNaN(date.getTime())) {
        return null;
    }
    return date.toLocaleString();
}

function formatTokenUsageSummary(
    usage: LlmTranslationTokenUsage | TranslationReportTokenUsageSummary | null,
    options?: {
        includeLocaleCount?: boolean;
    },
): string | null {
    if (!usage) {
        return null;
    }

    const summary = [
        `Total ${usage.totalTokens.toLocaleString()}`,
        `Prompt ${usage.promptTokens.toLocaleString()}`,
        `Completion ${usage.completionTokens.toLocaleString()}`,
    ];

    if (
        typeof usage.reasoningTokens === "number" &&
        Number.isFinite(usage.reasoningTokens) &&
        usage.reasoningTokens > 0
    ) {
        summary.push(`Reasoning ${usage.reasoningTokens.toLocaleString()}`);
    }

    if (
        typeof usage.cachedPromptTokens === "number" &&
        Number.isFinite(usage.cachedPromptTokens) &&
        usage.cachedPromptTokens > 0
    ) {
        summary.push(
            `Cached prompt ${usage.cachedPromptTokens.toLocaleString()}`,
        );
    }

    if (
        options?.includeLocaleCount &&
        "localeCount" in usage &&
        typeof usage.localeCount === "number" &&
        usage.localeCount > 0
    ) {
        summary.push(`Across ${usage.localeCount} locale(s)`);
    }

    return summary.join(" · ");
}

function formatHistoryLabel(value: string): string {
    return formatTimestamp(value) ?? "Unknown save";
}

function resolveDocument(
    summary: ContentPageSummary | null | undefined,
): MinimalContentDocument | null {
    if (!summary) {
        return null;
    }

    if (summary.document) {
        return contentToMinimalDocument(summary.document);
    }

    return createDocumentFromTree(
        [],
        {
            path: summary.path,
            title: summary.title ?? "Page title",
            seoTitle: summary.seoTitle ?? summary.title ?? "Page title",
            seoDescription: summary.seoDescription ?? "SEO description.",
            seoImage: summary.seoImage ?? undefined,
            navigation: true,
            extension: "md",
            meta: summary.meta ?? {},
        },
        { spacing: "none" },
    );
}

async function openPageForEditing(path: string, force = false): Promise<boolean> {
    const normalizedPath = toBasePath(normalizePagePath(path));
    if (!force && normalizedPath === selectedPath.value) {
        return false;
    }

    if (hasUnsavedChanges.value && normalizedPath !== selectedPath.value) {
        const confirmed = await confirmDiscardUnsavedChanges();
        if (!confirmed) {
            return false;
        }
        updateUnsavedState(false);
        lastSavedSnapshot.value = latestDocument.value
            ? JSON.stringify(latestDocument.value)
            : null;
    }

    if (isSelectingPage.value) {
        return false;
    }

    if (normalizedPath !== selectedPath.value) {
        selectedTranslationPointers.value = [];
        stagedDocumentsByLocale.value = {};
        resetTranslationPersistenceState();
        translationScopeLabel.value = null;
        pendingTranslationPayload.value = null;
        translationConfigError.value = null;
        isTranslationConfigDialogOpen.value = false;
        translationNotice.value = null;
        isTranslationDialogOpen.value = false;
        resetTranslationState();
    }

    hasLoadedInitialDocument.value = false;
    lastSavedSnapshot.value = null;
    isSelectingPage.value = true;
    selectionError.value = null;
    saveError.value = null;

    try {
        await contentStore.fetchPage(normalizedPath, force, {
            locale: activeLocale.value,
        });
        selectedPath.value = normalizedPath;
        lastSavedAt.value = null;
        selectedHistoryId.value = null;
        updateUnsavedState(false);
        contentStore
            .fetchHistory(normalizedPath, force, { locale: activeLocale.value })
            .catch(() => {});
        return true;
    } catch (error: any) {
        selectionError.value = error?.message || "Failed to load page content.";
        return false;
    } finally {
        isSelectingPage.value = false;
    }
}

async function handleRenameUrlFromActionsMenu(): Promise<void> {
    const sourcePath = selectedSummary.value?.path;
    if (!sourcePath || !canRenameSelectedUrl.value || typeof window === "undefined") {
        return;
    }

    const targetPath = window.prompt("New page URL", sourcePath);
    if (!targetPath || targetPath.trim() === sourcePath) {
        return;
    }

    isRenameUrlPending.value = true;
    saveError.value = null;
    try {
        const result = await contentStore.renamePageUrl({
            sourcePath,
            targetPath: targetPath.trim(),
            keepRedirect: false,
        });
        await openPageForEditing(result.page.path, true);
        closeActionsMenu();
    } catch (error: any) {
        saveError.value = error?.message || "Failed to rename page URL.";
    } finally {
        isRenameUrlPending.value = false;
    }
}

/** Opens the inline discard confirmation for the current local document changes. */
const openDiscardChangesConfirm = (): void => {
    if (pendingChangeCount.value > 0 && !isSelectingPage.value) {
        isDiscardChangesConfirmOpen.value = true;
    }
};

/** Closes the inline discard confirmation without modifying the local document. */
const closeDiscardChangesConfirm = (): void => {
    isDiscardChangesConfirmOpen.value = false;
};

/** Discards local document state and reloads the selected page from the server. */
async function handleDiscardDocumentChanges(): Promise<void> {
    if (
        pendingChangeCount.value === 0 ||
        !selectedPath.value ||
        isSelectingPage.value
    ) {
        return;
    }

    closeDiscardChangesConfirm();
    const didReload = await openPageForEditing(selectedPath.value, true);
    if (!didReload) {
        return;
    }

    builderRef.value?.discardFocusedEditForReload();
    isFocusedEditActive.value = false;
    stagedDocumentsByLocale.value = {};
    selectedTranslationPointers.value = [];
    updateUnsavedState(false);
}

function openPagePicker(): void {
    isPagePickerOpen.value = true;
    nextTick(() => {
        pagePickerSearchInputRef.value?.focus();
    });
}

function closePagePicker(): void {
    isPagePickerOpen.value = false;
}

async function openPageFromPicker(path: string): Promise<void> {
    const normalizedPath = toBasePath(normalizePagePath(path));
    if (selectedPath.value === normalizedPath) {
        closePagePicker();
        return;
    }

    const didOpen = await openPageForEditing(path);
    if (didOpen) {
        closePagePicker();
    }
}

function publicRouteForPath(path: string): string {
    const normalized = normalizePagePath(path);
    return normalized === "/" ? "/" : normalized;
}

function resetCreatePageForm(): void {
    newPageForm.path = "/";
    newPageForm.title = "";
    newPageForm.seoTitle = "";
    newPageForm.seoDescription = "";
    newPageForm.seoImage = "";
    newPageForm.meta = "{}";
    createPageError.value = null;
}

function showCreatePageModal(): void {
    resetCreatePageForm();
    isCreateModalOpen.value = true;
}

function parseMetaField(value: string): Record<string, any> {
    const trimmed = value.trim();
    if (!trimmed) {
        return {};
    }
    return JSON.parse(trimmed);
}

function normaliseSeoImage(value: string | null | undefined): string | null {
    return normalizeSeoImage(value ?? null);
}

function serialiseMetaField(
    value: Record<string, any> | null | undefined,
): string {
    if (!value || Object.keys(value).length === 0) {
        return "{}";
    }

    try {
        return JSON.stringify(value, null, 2);
    } catch (error) {
        console.debug(
            "[content-admin-workbench] failed to serialise meta",
            error,
        );
        return "{}";
    }
}

function deriveDuplicatePath(sourcePath: string | null | undefined): string {
    const normalized = normalizePagePath(sourcePath ?? "/");
    if (normalized === "/") {
        return "/copy";
    }
    if (normalized.endsWith("-copy")) {
        return `${normalized}-copy`;
    }
    return `${normalized}-copy`;
}

function resetDuplicatePageForm(document: MinimalContentDocument | null): void {
    const summary = selectedSummary.value;
    const sourceDoc = document ?? null;

    const sourcePath = sourceDoc?.path ?? summary?.path ?? "/";
    duplicatePageForm.path = deriveDuplicatePath(sourcePath);
    duplicatePageForm.title =
        sourceDoc?.title ?? summary?.title ?? "Page title";
    duplicatePageForm.seoTitle =
        sourceDoc?.seo?.title ??
        summary?.seoTitle ??
        sourceDoc?.title ??
        summary?.title ??
        "Page title";
    duplicatePageForm.seoDescription =
        sourceDoc?.seo?.description ??
        summary?.seoDescription ??
        "SEO description.";
    duplicatePageForm.seoImage = normalizeSeoImage(
        sourceDoc?.seo?.image ?? summary?.seoImage ?? "",
    ) ?? "";
    duplicatePageForm.meta = serialiseMetaField(
        sourceDoc?.meta ?? summary?.meta ?? {},
    );
    duplicatePageError.value = null;
}

function closeDuplicateModal(): void {
    isDuplicateModalOpen.value = false;
    duplicateNodes.value = [];
    duplicateSourceDocument.value = null;
    duplicatePageError.value = null;
}

const collectDuplicateNodes = (
    entries: MinimalContentEntry[] | undefined,
    basePath: number[] = [],
    ancestors: string[] = [],
): DuplicateNodeEntry[] => {
    if (!Array.isArray(entries)) {
        return [];
    }

    const collected: DuplicateNodeEntry[] = [];

    entries.forEach((entry, index) => {
        if (!Array.isArray(entry) || typeof entry[0] !== "string") {
            return;
        }

        const componentId = entry[0];
        const currentPath = [...basePath, index];
        const labelParts = [...ancestors, componentId];
        const label = labelParts.join(" › ");

        collected.push({
            key: currentPath.join("."),
            label,
            component: componentId,
            path: currentPath,
            selected: true,
        });

        const children = entry.slice(2) as MinimalContentEntry[];
        collected.push(
            ...collectDuplicateNodes(children, currentPath, labelParts),
        );
    });

    return collected;
};

const buildDuplicateNodes = (
    document: MinimalContentDocument | null,
): DuplicateNodeEntry[] => {
    if (!document) {
        return [];
    }

    const entries = document.body?.value ?? [];
    return collectDuplicateNodes(entries);
};

const filterComponentEntries = (
    entries: MinimalContentEntry[] | undefined,
    basePath: number[],
    allowed: Set<string>,
): MinimalContentEntry[] => {
    if (!Array.isArray(entries)) {
        return [];
    }

    const filtered: MinimalContentEntry[] = [];

    entries.forEach((entry, index) => {
        const currentPath = [...basePath, index];

        if (!Array.isArray(entry) || typeof entry[0] !== "string") {
            filtered.push(entry);
            return;
        }

        const key = currentPath.join(".");
        const children = entry.slice(2) as MinimalContentEntry[];
        const filteredChildren = filterComponentEntries(
            children,
            currentPath,
            allowed,
        );

        if (!allowed.has(key)) {
            return;
        }

        const rawProps = entry[1];
        const props =
            rawProps && typeof rawProps === "object"
                ? clonePlain(rawProps as Record<string, any>)
                : {};

        const rebuilt: MinimalContentEntry = [
            entry[0],
            props,
            ...filteredChildren,
        ];

        filtered.push(rebuilt);
    });

    return filtered;
};

const getDuplicateNodeIndent = (node: DuplicateNodeEntry): string => {
    const depth = Math.max(node.path.length - 1, 0);
    return `${depth * 0.75}rem`;
};

const setDuplicateNodeSelection = (key: string, selected: boolean): void => {
    const prefix = `${key}.`;

    duplicateNodes.value.forEach((entry) => {
        if (entry.key === key || entry.key.startsWith(prefix)) {
            entry.selected = selected;
        }
    });

    if (!selected) {
        return;
    }

    const segments = key.split(".");
    while (segments.length > 1) {
        segments.pop();
        const parentKey = segments.join(".");
        const parent = duplicateNodes.value.find(
            (entry) => entry.key === parentKey,
        );
        if (parent && !parent.selected) {
            parent.selected = true;
        }
    }
};

const handleDuplicateNodeToggle = (key: string, event: Event): void => {
    const target = event.target as HTMLInputElement | null;
    if (!target) {
        return;
    }
    setDuplicateNodeSelection(key, target.checked);
};

function showDuplicateModal(): void {
    if (!selectedSummary.value) {
        return;
    }

    const builder = builderRef.value;
    if (!builder) {
        const wrapped = new Error("Builder not ready.");
        duplicatePageError.value = wrapped.message;
        feedback.value.error?.(wrapped.message);
        return;
    }

    const serialized = builder.getSerializedDocument();
    duplicateSourceDocument.value = clonePlain(serialized);
    duplicateNodes.value = buildDuplicateNodes(duplicateSourceDocument.value);
    resetDuplicatePageForm(duplicateSourceDocument.value);
    duplicatePageError.value = null;
    isDuplicateModalOpen.value = true;
}

async function handleCreatePage(): Promise<void> {
    if (isCreatingPage.value) {
        return;
    }

    const normalizedPath = normalizePagePath(newPageForm.path);
    if (!normalizedPath) {
        createPageError.value = "Path is required.";
        return;
    }

    if (!newPageForm.title.trim()) {
        createPageError.value = "Title is required.";
        return;
    }

    let metaPayload: Record<string, any>;
    try {
        metaPayload = parseMetaField(newPageForm.meta);
    } catch (error: any) {
        createPageError.value = error?.message || "Meta must be valid JSON.";
        return;
    }

    isCreatingPage.value = true;
    createPageError.value = null;

    try {
        const seoImage = normaliseSeoImage(newPageForm.seoImage);
        const summary = await contentStore.createPage({
            path: normalizedPath,
            title: newPageForm.title,
            seoTitle: newPageForm.seoTitle || newPageForm.title,
            seoDescription: newPageForm.seoDescription || "SEO description.",
            seoImage,
            meta: metaPayload,
        }, { locale: contentI18nConfig.value.defaultLocale });
        await contentStore.fetchIndex(true);
        await openPageForEditing(normalizedPath, true);
        pagePickerQuery.value = "";
        isCreateModalOpen.value = false;
        emit("create-success", summary);
        feedback.value.success?.(`Page "${summary.title}" created.`, {
            label: "Edit Page",
            href: summary.path,
        });
    } catch (error: any) {
        const wrapped =
            error instanceof Error
                ? error
                : new Error(error?.message || "Failed to create page.");
        createPageError.value = wrapped.message;
        emit("create-error", wrapped);
        feedback.value.error?.(wrapped.message);
    } finally {
        isCreatingPage.value = false;
    }
}

async function handleDuplicatePage(): Promise<void> {
    if (isDuplicatePending.value || !selectedSummary.value) {
        return;
    }

    const builder = builderRef.value;
    if (!builder) {
        const wrapped = new Error("Builder not ready.");
        duplicatePageError.value = wrapped.message;
        emit("duplicate-error", wrapped);
        feedback.value.error?.(wrapped.message);
        return;
    }

    const normalizedPath = normalizePagePath(duplicatePageForm.path);
    if (!normalizedPath) {
        duplicatePageError.value = "Path is required.";
        return;
    }

    if (!duplicatePageForm.title.trim()) {
        duplicatePageError.value = "Title is required.";
        return;
    }

    let metaPayload: Record<string, any>;
    try {
        metaPayload = parseMetaField(duplicatePageForm.meta);
    } catch (error: any) {
        duplicatePageError.value = error?.message || "Meta must be valid JSON.";
        return;
    }

    try {
        isDuplicatePending.value = true;
        duplicatePageError.value = null;

        const baseDocument = duplicateSourceDocument.value
            ? clonePlain(duplicateSourceDocument.value)
            : clonePlain(builder.getSerializedDocument());
        const selectedComponentKeys = new Set(
            duplicateNodes.value
                .filter((entry) => entry.selected)
                .map((entry) => entry.key),
        );
        const filteredBody = filterComponentEntries(
            baseDocument.body?.value,
            [],
            selectedComponentKeys,
        );

        const duplicatedSeoImage = normaliseSeoImage(duplicatePageForm.seoImage);
        const duplicatedMinimal: MinimalContentDocument = {
            ...baseDocument,
            id: contentIdFromPath(normalizedPath),
            path: normalizedPath,
            title: duplicatePageForm.title,
            seo: {
                title: duplicatePageForm.seoTitle || duplicatePageForm.title,
                description:
                    duplicatePageForm.seoDescription || "SEO description.",
                image: duplicatedSeoImage,
            },
            meta: metaPayload,
            stem: deriveStem(normalizedPath),
            body: {
                type: baseDocument.body?.type ?? "minimal",
                value: filteredBody,
            },
        };

        const contentDocument = minimalToContentDocument(duplicatedMinimal);
        const duplicatedSummary = await contentStore.saveDocument(contentDocument, {
            method: "POST",
            locale: contentI18nConfig.value.defaultLocale,
        });

        await contentStore.fetchIndex(true);
        closeDuplicateModal();
        updateUnsavedState(false);
        lastSavedSnapshot.value = null;
        await openPageForEditing(duplicatedSummary.path, true);
        emit("duplicate-success", duplicatedSummary);
        feedback.value.success?.(
            `Page "${duplicatedSummary.title}" duplicated.`,
            {
                label: "Edit Page",
                href: duplicatedSummary.path,
            },
        );
    } catch (error: any) {
        const wrapped =
            error instanceof Error
                ? error
                : new Error(error?.message || "Failed to duplicate page.");
        duplicatePageError.value = wrapped.message;
        emit("duplicate-error", wrapped);
        feedback.value.error?.(wrapped.message);
    } finally {
        isDuplicatePending.value = false;
    }
}

function handleDocumentChange(document: MinimalContentDocument): void {
    latestDocument.value = document;
    lastSavedAt.value = null;
    const serialized = JSON.stringify(document);
    const wasBootstrapped = hasLoadedInitialDocument.value;
    hasLoadedInitialDocument.value = true;

    if (!wasBootstrapped || lastSavedSnapshot.value === null) {
        savedSourceBody.value = clonePlain(selectedSummary.value?.document?.body ?? document.body);
        lastSavedSnapshot.value = serialized;
        updateUnsavedState(hasActiveLocaleStagedDocument.value);
    } else {
        updateUnsavedState(serialized !== lastSavedSnapshot.value);
    }

    emit("document-change", document);
}

function handleDocumentPreviewChange(document: MinimalContentDocument): void {
    emit("document-preview-change", document);
}

function handleFontPreviewChange(payload: {
    sansFamily: string;
    displayFamily: string;
    cssHrefs: string[];
}): void {
    emit("font-preview-change", payload);
}

function handleThemePreviewChange(payload: {
    tokens: Record<string, string>;
}): void {
    emit("theme-preview-change", payload);
}

function handleNodeFocus(
    payload:
        | {
              uid?: string;
              path?: string;
              mode?: string;
              propKey?: string;
              propPath?: string;
              scrollBlock?: ScrollLogicalPosition;
              forceScroll?: boolean;
          }
        | Event,
): void {
    if (!payload || typeof payload !== "object" || payload instanceof Event) {
        return;
    }
    if (typeof payload.uid !== "string" || typeof payload.path !== "string") {
        return;
    }
    emit("node-focus", {
        uid: payload.uid,
        path: payload.path,
        mode:
            payload.mode === "flash" ||
            payload.mode === "lock" ||
            payload.mode === "clear"
                ? payload.mode
                : undefined,
        propKey:
            typeof payload.propKey === "string" ? payload.propKey : undefined,
        propPath:
            typeof payload.propPath === "string" ? payload.propPath : undefined,
        scrollBlock: payload.scrollBlock,
        forceScroll: payload.forceScroll === true,
    });
}

type TranslateScopePayload = {
    scopeMode: LlmTranslationScopeMode;
    scopePointer: string | null;
    label?: string;
    selectedScopePointers?: string[];
};

const setTranslationNotice = (
    type: "success" | "error",
    message: string,
) => {
    translationNotice.value = { type, message };
    if (type === "error") {
        console.warn("[content][llm-translations]", message);
    }
};

const normalizeSelectedTranslationPointers = (value: unknown): string[] => {
    if (!Array.isArray(value)) {
        return [];
    }

    return Array.from(
        new Set(
            value
                .filter((entry): entry is string => typeof entry === "string")
                .map((entry) => entry.trim())
                .filter((entry) => entry.startsWith("/")),
        ),
    ).sort();
};

const pendingSelectedScopePointers = computed(() =>
    normalizeSelectedTranslationPointers(
        pendingTranslationPayload.value?.selectedScopePointers,
    ),
);
const pendingSelectedScopeCount = computed(
    () => pendingSelectedScopePointers.value.length,
);

const handleSelectedTranslationPointersUpdate = (value: unknown): void => {
    selectedTranslationPointers.value = normalizeSelectedTranslationPointers(value);
};

const getLocaleLabel = (locale: string): string =>
    resolveLocaleMeta(locale).label;

const getLocaleFlagSvg = (locale: string): string =>
    resolveLocaleMeta(locale).flagSvg;

const cloneMinimalForDebug = (
    document: MinimalContentDocument | null | undefined,
): MinimalContentDocument | null =>
    document ? clonePlain(document) : null;

const cloneRecordForDebug = (
    value: Record<string, any> | null | undefined,
): Record<string, any> | null => (value ? clonePlain(value) : null);

function mergeTranslationLocaleDebug(
    locale: string,
    patch: Partial<{
        stagedMinimalDocument: MinimalContentDocument | null;
        persistRequestDocument: Record<string, any> | null;
        persistResponseDocument: Record<string, any> | null;
    }>,
): void {
    const current = translationDebugByLocale.value[locale] ?? {
        updatedAt: new Date().toISOString(),
        stagedMinimalDocument: null,
        persistRequestDocument: null,
        persistResponseDocument: null,
    };
    const next = {
        ...current,
        ...patch,
        updatedAt: new Date().toISOString(),
    };
    translationDebugByLocale.value = {
        ...translationDebugByLocale.value,
        [locale]: next,
    };
}

const toTranslationDebugDocumentDump = (document: unknown) => {
    if (!document || typeof document !== "object") {
        return null;
    }
    const raw = document as Record<string, any>;
    const body = raw.body && typeof raw.body === "object" ? raw.body : null;
    const bodyValue = Array.isArray(body?.value) ? body.value : null;
    const meta = raw.meta && typeof raw.meta === "object" ? raw.meta : null;
    const contentI18n =
        meta &&
        meta.contentI18n &&
        typeof meta.contentI18n === "object" &&
        !Array.isArray(meta.contentI18n)
            ? meta.contentI18n
            : null;

    return {
        id:
            typeof raw.id === "string"
                ? raw.id
                : typeof raw._id === "string"
                    ? raw._id
                    : null,
        path: typeof raw.path === "string" ? raw.path : null,
        contentI18n,
        bodyValue,
    };
};

function getTranslationLocaleDebugDump(locale: string): string {
    const reportEntry =
        translationLastResult.value?.report.localeResults.find(
            (entry) => entry.locale === locale,
        ) ?? null;
    const debugState = translationDebugByLocale.value[locale] ?? null;
    const stagedLiveDocument =
        stagedDocumentsByLocale.value[locale] ?? null;

    const payload = {
        locale,
        sourceLocale: translationLastResult.value?.sourceLocale ?? null,
        overwriteMode: translationLastResult.value?.overwriteMode ?? null,
        report: reportEntry
            ? {
                  status: reportEntry.status,
                  translatedCount: reportEntry.translatedCount,
                  appliedCount: reportEntry.appliedCount,
                  skippedCount: reportEntry.skippedCount,
                  returnedTranslations: Array.isArray(reportEntry.translations)
                      ? reportEntry.translations
                      : [],
              }
            : null,
        stagedMinimal: toTranslationDebugDocumentDump(
            debugState?.stagedMinimalDocument ?? stagedLiveDocument,
        ),
        persistRequest: toTranslationDebugDocumentDump(
            debugState?.persistRequestDocument ?? null,
        ),
        persistResponse: toTranslationDebugDocumentDump(
            debugState?.persistResponseDocument ?? null,
        ),
        debugUpdatedAt: debugState?.updatedAt ?? null,
    };

    return JSON.stringify(payload, null, 2);
}

function getTranslationDraftValue(
    locale: string,
    key: string,
    fallback = "",
): string {
    const localeDrafts = translationDraftValuesByLocale.value[locale];
    const value = localeDrafts?.[key];
    return typeof value === "string" ? value : fallback;
}

function isTranslationDraftChanged(
    locale: string,
    key: string,
    original: string,
): boolean {
    return getTranslationDraftValue(locale, key, original) !== original;
}

function isTranslationDraftEditable(locale: string): boolean {
    return (
        !isLocaleTranslationPersistPending(locale) &&
        !isLocaleTranslationPersisted(locale)
    );
}

const INTEGER_POINTER_SEGMENT = /^(?:0|[1-9]\d*)$/;
const SEO_TITLE_POINTER = "/__seo/title";
const SEO_DESCRIPTION_POINTER = "/__seo/description";

function decodePointerSegment(segment: string): string {
    return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

function parseBodyPointer(pointer: string): string[] | null {
    if (typeof pointer !== "string" || !pointer.startsWith("/")) {
        return null;
    }
    const segments = pointer
        .split("/")
        .slice(1)
        .map((segment) => decodePointerSegment(segment));
    return segments.length ? segments : null;
}

function parseJsonString(value: string): unknown | null {
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}

function readPointerValue(container: unknown, segments: string[]): unknown {
    let cursor: any = container;
    for (let index = 0; index < segments.length; index += 1) {
        const key = resolveContainerSegment(cursor, segments[index]!);
        if (Array.isArray(cursor)) {
            if (
                typeof key !== "number" ||
                key < 0 ||
                key >= cursor.length ||
                typeof cursor[key] === "undefined"
            ) {
                return undefined;
            }
            cursor = cursor[key];
            continue;
        }
        if (!cursor || typeof cursor !== "object" || !(key in cursor)) {
            return undefined;
        }
        cursor = cursor[key];
    }
    return cursor;
}

function writePointerValue(
    container: unknown,
    segments: string[],
    value: unknown,
): boolean {
    if (!segments.length) {
        return false;
    }

    let cursor: any = container;
    for (let index = 0; index < segments.length - 1; index += 1) {
        const key = resolveContainerSegment(cursor, segments[index]!);
        if (Array.isArray(cursor)) {
            if (
                typeof key !== "number" ||
                key < 0 ||
                key >= cursor.length ||
                typeof cursor[key] === "undefined"
            ) {
                return false;
            }
            cursor = cursor[key];
            continue;
        }
        if (!cursor || typeof cursor !== "object" || !(key in cursor)) {
            return false;
        }
        cursor = cursor[key];
    }

    const leafKey = resolveContainerSegment(cursor, segments[segments.length - 1]!);
    if (Array.isArray(cursor)) {
        if (
            typeof leafKey !== "number" ||
            leafKey < 0 ||
            leafKey >= cursor.length
        ) {
            return false;
        }
        cursor[leafKey] = value;
        return true;
    }
    if (!cursor || typeof cursor !== "object" || typeof leafKey !== "string") {
        return false;
    }
    (cursor as Record<string, unknown>)[leafKey] = value;
    return true;
}

type EncodedPointerWriteTarget = {
    encodedSegments: string[];
    nestedSegments: string[];
    parsedRoot: unknown;
};

function resolveEncodedPointerWriteTarget(
    bodyValue: unknown,
    segments: string[],
): EncodedPointerWriteTarget | null {
    for (let index = 0; index < segments.length; index += 1) {
        const segment = segments[index]!;
        if (segment.startsWith(":")) {
            continue;
        }

        const encodedSegments = [
            ...segments.slice(0, index),
            `:${segment}`,
        ];
        const encodedRaw = readPointerValue(bodyValue, encodedSegments);
        if (typeof encodedRaw !== "string") {
            continue;
        }

        const parsedRoot = parseJsonString(encodedRaw);
        if (parsedRoot === null) {
            continue;
        }

        return {
            encodedSegments,
            nestedSegments: segments.slice(index + 1),
            parsedRoot,
        };
    }

    return null;
}

function toPathSegments(segments: string[]): Array<string | number> {
    return segments.map((segment) =>
        INTEGER_POINTER_SEGMENT.test(segment)
            ? Number.parseInt(segment, 10)
            : segment,
    );
}

function resolveContainerSegment(
    container: unknown,
    segment: string,
): string | number {
    if (Array.isArray(container) && INTEGER_POINTER_SEGMENT.test(segment)) {
        return Number.parseInt(segment, 10);
    }
    return segment;
}

function setBodyPointerStringValue(
    bodyValue: unknown,
    pointer: string,
    value: string,
): boolean {
    const segments = parseBodyPointer(pointer);
    if (!segments || !segments.length) {
        return false;
    }

    const encodedTarget = resolveEncodedPointerWriteTarget(bodyValue, segments);
    if (encodedTarget) {
        const nextParsedRoot =
            encodedTarget.nestedSegments.length > 0
                ? setValueAtPath(
                      encodedTarget.parsedRoot,
                      toPathSegments(encodedTarget.nestedSegments),
                      value,
                  )
                : value;

        const didWriteEncoded = writePointerValue(
            bodyValue,
            encodedTarget.encodedSegments,
            JSON.stringify(nextParsedRoot),
        );
        if (!didWriteEncoded) {
            return false;
        }

        // Keep legacy direct mirror props (if present) in sync with encoded values.
        const directExistingValue = readPointerValue(bodyValue, segments);
        if (typeof directExistingValue !== "undefined") {
            writePointerValue(bodyValue, segments, value);
        }
        return true;
    }

    return writePointerValue(bodyValue, segments, value);
}

function setDocumentPointerStringValue(
    document: MinimalContentDocument,
    pointer: string,
    value: string,
): boolean {
    if (pointer === SEO_TITLE_POINTER) {
        if (!document.seo || typeof document.seo !== "object") {
            document.seo = {
                title: value,
                description: "",
                image: null,
            };
            return true;
        }
        document.seo.title = value;
        return true;
    }

    if (pointer === SEO_DESCRIPTION_POINTER) {
        if (!document.seo || typeof document.seo !== "object") {
            document.seo = {
                title: "",
                description: value,
                image: null,
            };
            return true;
        }
        document.seo.description = value;
        return true;
    }

    if (!document.body || !Array.isArray(document.body.value)) {
        return false;
    }

    return setBodyPointerStringValue(document.body.value, pointer, value);
}

function applyTranslationDraftToStagedDocument(
    locale: string,
    pointer: string,
    value: string,
): boolean {
    const staged = stagedDocumentsByLocale.value[locale];
    if (!staged) {
        return false;
    }

    const nextStaged = clonePlain(staged);
    const applied = setDocumentPointerStringValue(nextStaged, pointer, value);
    if (!applied) {
        return false;
    }

    stagedDocumentsByLocale.value = {
        ...stagedDocumentsByLocale.value,
        [locale]: nextStaged,
    };
    mergeTranslationLocaleDebug(locale, {
        stagedMinimalDocument: cloneMinimalForDebug(nextStaged),
    });
    return true;
}

function applyAllDraftsToStagedDocument(locale: string): MinimalContentDocument | null {
    const staged = stagedDocumentsByLocale.value[locale];
    if (!staged) {
        return null;
    }

    const localeDrafts = translationDraftValuesByLocale.value[locale] ?? {};
    const nextStaged = clonePlain(staged);
    for (const [pointer, value] of Object.entries(localeDrafts)) {
        setDocumentPointerStringValue(nextStaged, pointer, value);
    }

    stagedDocumentsByLocale.value = {
        ...stagedDocumentsByLocale.value,
        [locale]: nextStaged,
    };
    mergeTranslationLocaleDebug(locale, {
        stagedMinimalDocument: cloneMinimalForDebug(nextStaged),
    });
    return nextStaged;
}

function updateTranslationDraft(
    locale: string,
    key: string,
    value: string,
): void {
    const localeDrafts = translationDraftValuesByLocale.value[locale] ?? {};
    translationDraftValuesByLocale.value = {
        ...translationDraftValuesByLocale.value,
        [locale]: {
            ...localeDrafts,
            [key]: value,
        },
    };

    if (!isTranslationDraftEditable(locale)) {
        return;
    }

    const applied = applyTranslationDraftToStagedDocument(locale, key, value);
    if (!applied) {
        console.warn(
            `[content][llm-translations] Unable to apply staged draft value for ${locale} at ${key}`,
        );
    }
}

function handleTranslationDraftInput(
    locale: string,
    key: string,
    event: Event,
): void {
    const target = event.target as HTMLTextAreaElement | null;
    if (!target) {
        return;
    }
    updateTranslationDraft(locale, key, target.value);
}

function getTranslationLocalePersistState(
    entry: Pick<LlmTranslationLocaleReportEntry, "locale" | "status">,
): {
    label: string;
    className: string;
} {
    if (entry.status !== "ok") {
        return {
            label: "failed",
            className: "translation-modal__locale-persist-state--error",
        };
    }
    if (isLocaleTranslationPersistPending(entry.locale)) {
        return {
            label: "persisting",
            className: "translation-modal__locale-persist-state--pending",
        };
    }
    if (isLocaleTranslationPersisted(entry.locale)) {
        return {
            label: "persisted",
            className: "translation-modal__locale-persist-state--persisted",
        };
    }
    return {
        label: "not persisted",
        className: "translation-modal__locale-persist-state--staged",
    };
}

function resetTranslationPersistenceState(): void {
    isTranslationPersistPendingByLocale.value = {};
    persistedTranslationLocales.value = {};
    isPersistAllTranslationsPending.value = false;
    translationDraftValuesByLocale.value = {};
    translationDebugByLocale.value = {};
}

function isLocaleTranslationPersistPending(locale: string): boolean {
    return Boolean(isTranslationPersistPendingByLocale.value[locale]);
}

function isLocaleTranslationPersisted(locale: string): boolean {
    return Boolean(persistedTranslationLocales.value[locale]);
}

function setLocaleTranslationPersistPending(
    locale: string,
    value: boolean,
): void {
    const next = { ...isTranslationPersistPendingByLocale.value };
    if (value) {
        next[locale] = true;
    } else {
        delete next[locale];
    }
    isTranslationPersistPendingByLocale.value = next;
}

const applyStagedTranslations = (
    stagedByLocale: Record<string, MinimalContentDocument> | null | undefined,
) => {
    const entries = Object.entries(stagedByLocale ?? {});
    if (!entries.length) {
        return [];
    }

    const next = { ...stagedDocumentsByLocale.value };
    const appliedLocales: string[] = [];

    for (const [locale, document] of entries) {
        next[locale] = clonePlain(document);
        appliedLocales.push(locale);
        mergeTranslationLocaleDebug(locale, {
            stagedMinimalDocument: cloneMinimalForDebug(document),
            persistRequestDocument: null,
            persistResponseDocument: null,
        });
    }

    stagedDocumentsByLocale.value = next;
    return appliedLocales;
};

const resolveTranslationSourceDocument = async (
    path: string,
    sourceLocale: string,
    builder: BuilderWorkbenchInstance,
): Promise<MinimalContentDocument> => {
    const stagedSource = stagedDocumentsByLocale.value[sourceLocale];
    if (stagedSource) {
        return clonePlain(stagedSource);
    }

    if (sourceLocale === activeLocale.value) {
        return builder.getSerializedDocument();
    }

    await contentStore.fetchPage(path, false, { locale: sourceLocale });
    const sourceSummary = contentStore.getPage(path, sourceLocale);
    if (!sourceSummary?.document) {
        throw new Error(`Source locale document not found for ${sourceLocale}.`);
    }

    return contentToMinimalDocument(sourceSummary.document);
};

const runScopedTranslation = async (
    payload: TranslateScopePayload,
): Promise<void> => {
    translationNotice.value = null;
    resetTranslationPersistenceState();

    if (!selectedSummary.value) {
        setTranslationNotice("error", "Select a page before translating.");
        return;
    }

    if (selectedHistoryId.value) {
        const message = "Switch to Current version before running translation.";
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
        return;
    }

    if (!translationTargetLocales.value.length) {
        const message = "Select at least one target locale.";
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
        return;
    }

    const builder = builderRef.value;
    if (!builder) {
        const message = "Builder not ready.";
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
        return;
    }

    const path = selectedPath.value ?? selectedSummary.value.path;
    const sourceLocale = translationSourceLocale.value;
    if (!availableLocales.value.includes(sourceLocale)) {
        const message = "Select a valid source locale.";
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
        return;
    }

    if (translationTargetLocales.value.includes(sourceLocale)) {
        const message = "Source locale cannot also be a destination locale.";
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
        return;
    }

    const sourceDocument = await resolveTranslationSourceDocument(
        path,
        sourceLocale,
        builder,
    );
    translationScopeLabel.value = payload.label ?? null;
    isTranslationDialogOpen.value = true;

    const result = await runTranslation({
        path,
        sourceLocale,
        targetLocales: translationTargetLocales.value,
        sourceDocument,
        scopeMode: payload.scopeMode,
        scopePointer: payload.scopePointer,
        overwriteMode: translationOverwriteMode.value,
        selectedScopePointers: payload.selectedScopePointers,
    });

    const appliedLocales = applyStagedTranslations(result.stagedDocumentsByLocale);
    if (appliedLocales.includes(activeLocale.value)) {
        const staged = stagedDocumentsByLocale.value[activeLocale.value];
        if (staged) {
            builder.loadDocument(clonePlain(staged));
            updateUnsavedState(true);
        }
    }

    const successCount = result.report.localeResults.filter(
        (entry) => entry.status === "ok",
    ).length;
    const errorCount = result.report.localeResults.length - successCount;
    const firstError = result.report.localeResults.find(
        (entry) => entry.status === "error" && typeof entry.error === "string",
    );
    const scopeLabel = payload.label?.trim() || payload.scopeMode;
    if (successCount > 0) {
        const message = `Translation (${scopeLabel}) completed for ${successCount} locale(s)${
            errorCount > 0 ? `, ${errorCount} failed` : ""
        }.`;
        setTranslationNotice("success", message);
        feedback.value.success?.(message);
        if (selectedTranslationPointers.value.length > 0) {
            selectedTranslationPointers.value = [];
        }
    } else {
        const message = firstError?.error
            ? `Translation (${scopeLabel}) failed for all selected locales. ${firstError.locale}: ${firstError.error}`
            : `Translation (${scopeLabel}) failed for all selected locales.`;
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
    }
};

const closeTranslationDialog = (): void => {
    if (isTranslationPending.value) {
        return;
    }
    isTranslationDialogOpen.value = false;
};

const openTranslationConfigDialog = (payload: TranslateScopePayload): void => {
    if (!selectedSummary.value) {
        setTranslationNotice("error", "Select a page before translating.");
        return;
    }

    if (selectedHistoryId.value) {
        const message = "Switch to Current version before running translation.";
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
        return;
    }

    pendingTranslationPayload.value = payload;
    translationConfigError.value = null;
    translationSourceLocale.value = activeLocale.value;
    const allowedTargets = new Set(translationLocaleOptions.value);
    translationTargetLocales.value = translationTargetLocales.value.filter(
        (locale) => allowedTargets.has(locale),
    );
    if (!translationTargetLocales.value.length) {
        translationTargetLocales.value = [...translationLocaleOptions.value];
    }
    isTranslationConfigDialogOpen.value = true;
};

const closeTranslationConfigDialog = (): void => {
    if (isTranslationPending.value) {
        return;
    }
    isTranslationConfigDialogOpen.value = false;
    pendingTranslationPayload.value = null;
    translationConfigError.value = null;
};

const clearPendingTranslationSelection = (): void => {
    if (isTranslationPending.value || !pendingTranslationPayload.value) {
        return;
    }

    if (!pendingSelectedScopeCount.value) {
        return;
    }

    selectedTranslationPointers.value = [];
    pendingTranslationPayload.value = {
        ...pendingTranslationPayload.value,
        label:
            pendingTranslationPayload.value.scopeMode === "page"
                ? "Page"
                : pendingTranslationPayload.value.label,
        selectedScopePointers: undefined,
    };
};

const confirmTranslationConfigAndRun = async (): Promise<void> => {
    if (isTranslationPending.value) {
        return;
    }

    const payload = pendingTranslationPayload.value;
    if (!payload) {
        return;
    }

    if (!availableLocales.value.includes(translationSourceLocale.value)) {
        translationConfigError.value = "Select a valid source locale.";
        return;
    }

    if (translationTargetLocales.value.includes(translationSourceLocale.value)) {
        translationConfigError.value =
            "Source locale cannot also be a destination locale.";
        return;
    }

    if (!translationTargetLocales.value.length) {
        translationConfigError.value = "Select at least one target locale.";
        return;
    }

    isTranslationConfigDialogOpen.value = false;
    pendingTranslationPayload.value = null;
    translationConfigError.value = null;

    try {
        await runScopedTranslation(payload);
    } catch (error: any) {
        const message =
            error instanceof Error
                ? error.message
                : String(error?.message ?? "Translation failed");
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
    }
};

const persistTranslatedLocale = async (locale: string): Promise<void> => {
    if (isTranslationPending.value || isLocaleTranslationPersistPending(locale)) {
        return;
    }

    if (selectedHistoryId.value) {
        const message =
            "Switch to Current version before persisting translated locales.";
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
        return;
    }

    const staged =
        applyAllDraftsToStagedDocument(locale) ??
        stagedDocumentsByLocale.value[locale];
    if (!staged) {
        const message = `No staged translation available for ${locale}.`;
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
        return;
    }

    try {
        setLocaleTranslationPersistPending(locale, true);

        const contentDocument = minimalToContentDocument(clonePlain(staged));
        const existing = contentStore.getPage(
            selectedPath.value ?? staged.path,
            locale,
        )?.document;

        if (existing?._id) {
            contentDocument._id = existing._id;
        }
        if (existing?._rev) {
            contentDocument._rev = existing._rev;
        }
        if (existing?.createdAt) {
            contentDocument.createdAt = existing.createdAt;
        }

        mergeTranslationLocaleDebug(locale, {
            stagedMinimalDocument: cloneMinimalForDebug(staged),
            persistRequestDocument: cloneRecordForDebug(
                contentDocument as unknown as Record<string, any>,
            ),
        });

        const savedSummary = await contentStore.saveDocument(contentDocument, {
            locale,
        });

        mergeTranslationLocaleDebug(locale, {
            persistResponseDocument: cloneRecordForDebug(
                savedSummary.document as unknown as Record<string, any>,
            ),
        });

        const nextPersisted = { ...persistedTranslationLocales.value };
        nextPersisted[locale] = new Date().toISOString();
        persistedTranslationLocales.value = nextPersisted;

        const nextStaged = { ...stagedDocumentsByLocale.value };
        delete nextStaged[locale];
        stagedDocumentsByLocale.value = nextStaged;

        const message = `Persisted translation for ${locale}.`;
        setTranslationNotice("success", message);
        feedback.value.success?.(message, {
            label: "View Page",
            href: savedSummary.path,
        });
    } catch (error: any) {
        const message =
            error instanceof Error
                ? error.message
                : String(error?.message ?? `Failed to persist locale ${locale}.`);
        setTranslationNotice("error", message);
        feedback.value.error?.(message);
    } finally {
        setLocaleTranslationPersistPending(locale, false);
    }
};

const persistAllTranslatedLocales = async (): Promise<void> => {
    if (isTranslationPending.value || isPersistAllTranslationsPending.value) {
        return;
    }

    const locales = translationLocaleResults.value
        .filter((entry) => entry.status === "ok")
        .map((entry) => entry.locale)
        .filter(
            (locale) =>
                !!stagedDocumentsByLocale.value[locale] &&
                !isLocaleTranslationPersistPending(locale) &&
                !isLocaleTranslationPersisted(locale),
        );

    if (!locales.length) {
        setTranslationNotice("error", "No staged locale translations to persist.");
        return;
    }

    isPersistAllTranslationsPending.value = true;
    try {
        for (const locale of locales) {
            await persistTranslatedLocale(locale);
        }
    } finally {
        isPersistAllTranslationsPending.value = false;
    }
};

const handleTranslateScope = async (
    payload: TranslateScopePayload,
): Promise<void> => {
    openTranslationConfigDialog(payload);
};

const handleTranslatePage = async (): Promise<void> => {
    const selectedPointers = normalizeSelectedTranslationPointers(
        selectedTranslationPointers.value,
    );
    await handleTranslateScope({
        scopeMode: "page",
        scopePointer: null,
        label: selectedPointers.length
            ? `Selected fields (${selectedPointers.length})`
            : "Page",
        selectedScopePointers: selectedPointers.length
            ? selectedPointers
            : undefined,
    });
};

const openTranslatedLocale = async (locale: string): Promise<void> => {
    if (!availableLocales.value.includes(locale)) {
        return;
    }

    if (locale === activeLocale.value) {
        const staged = stagedDocumentsByLocale.value[locale];
        if (staged) {
            builderRef.value?.loadDocument(clonePlain(staged));
            updateUnsavedState(true);
        }
        return;
    }

    activeLocale.value = locale;
};

/** Capture exactly the component edits being reviewed before opening the modal. */
function openEditedExperiment(): void {
    const builder = builderRef.value;
    if (!builder || !lastSavedSnapshot.value || !savedSourceBody.value) return;
    if (!builder.commitPendingMetadata()) {
        saveError.value = "Review the page metadata validation errors first.";
        return;
    }
    const baseline = JSON.parse(lastSavedSnapshot.value) as MinimalContentDocument;
    const editedBody = builder.getSerializedDocument().body;
    const changes = diffExperimentBodies(baseline.body, editedBody);
    if (!changes.length) {
        saveError.value = "Edit a component or its content to create variant B.";
        return;
    }
    saveError.value = null;
    experimentReview.value = {
        baseBody: clonePlain(savedSourceBody.value),
        reviewBaseBody: baseline.body,
        editedBody,
        changes,
    };
    isExperimentDialogOpen.value = true;
}

/** Return the editor to A after B is persisted, retaining separate pending metadata. */
function finishEditedExperiment(run: ContentExperiment): void {
    const builder = builderRef.value;
    const review = experimentReview.value;
    if (!builder || !review || !lastSavedSnapshot.value) return;
    const current = builder.getSerializedDocument();
    if (JSON.stringify(current.body) === JSON.stringify(review.editedBody)) {
        const baseline = JSON.parse(lastSavedSnapshot.value) as MinimalContentDocument;
        builder.discardFocusedEditForReload();
        isFocusedEditActive.value = false;
        builder.loadDocument({ ...current, body: baseline.body });
    }
    void refreshExperiments();
    lastSavedExperiment.value = run;
    isExperimentDialogOpen.value = false;
    experimentReview.value = undefined;
    feedback.value.success?.("Variant B saved.", {
        label: "View results",
        href: "/admin/analytics?experiment=" + encodeURIComponent(run.id),
    });
}

async function handleSaveDocument(): Promise<void> {
    if (isSavePending.value || !selectedSummary.value) {
        return;
    }
    const builder = builderRef.value;
    if (!builder) {
        const wrapped = new Error("Builder not ready.");
        saveError.value = wrapped.message;
        emit("save-error", wrapped);
        feedback.value.error?.(wrapped.message);
        return;
    }

    try {
        isSavePending.value = true;
        lastSavedExperiment.value = null;
        saveError.value = null;

        if (!builder.commitPendingMetadata()) {
            throw new Error("Review the page metadata validation errors before saving.");
        }

        const serialized = builder.getSerializedDocument();
        const contentDocument = minimalToContentDocument(serialized);

        if (selectedSummary.value.document) {
            contentDocument._id = selectedSummary.value.document._id;
            contentDocument._rev = selectedSummary.value.document._rev;
            contentDocument.createdAt =
                selectedSummary.value.document.createdAt ?? null;
        }

        const savedSummary = await contentStore.saveDocument(contentDocument, {
            locale: activeLocale.value,
        });
        selectedPath.value = toBasePath(savedSummary.path);
        lastSavedAt.value = savedSummary.updatedAt ?? new Date().toISOString();
        selectedHistoryId.value = null;
        if (stagedDocumentsByLocale.value[activeLocale.value]) {
            const next = { ...stagedDocumentsByLocale.value };
            delete next[activeLocale.value];
            stagedDocumentsByLocale.value = next;
        }

        const savedMinimalDocument = savedSummary.document
            ? contentToMinimalDocument(savedSummary.document)
            : clonePlain(serialized);
        const savedSnapshot = JSON.stringify(savedMinimalDocument);
        const currentSnapshot = JSON.stringify(serialized);
        latestDocument.value = clonePlain(savedMinimalDocument);
        savedSourceBody.value = clonePlain(savedMinimalDocument.body);
        lastSavedSnapshot.value = savedSnapshot;
        if (savedSnapshot !== currentSnapshot) {
            builder.loadDocument(clonePlain(savedMinimalDocument));
        }
        updateUnsavedState(false);
        showSaveConfirmedState();

        emit("save-success", savedSummary);
        feedback.value.success?.(
            `Page "${savedSummary.title}" saved successfully`,
            {
                label: "View Page",
                href: savedSummary.path,
            },
        );
    } catch (error: any) {
        const wrapped =
            error instanceof Error
                ? error
                : new Error(error?.message || "Failed to save page.");
        saveError.value = wrapped.message;
        emit("save-error", wrapped);
        feedback.value.error?.(wrapped.message);
    } finally {
        isSavePending.value = false;
    }
}

async function handleFocusedEditorSave(): Promise<void> {
    await handleSaveDocument();
    if (saveError.value) {
        throw new Error(saveError.value);
    }
}

async function handleSelectHistory(entryId: string): Promise<void> {
    if (!selectedSummary.value?.path) {
        return;
    }

    const targetId = entryId ?? "";
    if (targetId === (selectedHistoryId.value ?? "")) {
        return;
    }

    if (hasUnsavedChanges.value) {
        const confirmed = await confirmDiscardUnsavedChanges();
        if (!confirmed) {
            return;
        }
        updateUnsavedState(false);
        lastSavedSnapshot.value = null;
    }

    hasLoadedInitialDocument.value = false;
    lastSavedSnapshot.value = null;

    if (!targetId) {
        selectedHistoryId.value = null;
        return;
    }

    try {
        await contentStore.fetchHistory(selectedSummary.value.path, false, {
            locale: activeLocale.value,
        });
        selectedHistoryId.value = targetId;
    } catch (error: any) {
        const wrapped =
            error instanceof Error
                ? error
                : new Error(error?.message || "Failed to load history entry.");
        feedback.value.error?.(wrapped.message);
    }
}

const closeHistoryMenu = () => {
    isHistoryMenuOpen.value = false;
};

const closeActionsMenu = () => {
    isActionsMenuOpen.value = false;
};

const closeTranslationMenu = () => {
    isTranslationMenuOpen.value = false;
};

watch(
    () => forcePreviewMotion.value,
    (value) => {
        emit("preview-motion-change", {
            forceMotion: value,
            mediaPreference: value ? "no-preference" : "reduce",
        });
    },
    { immediate: true },
);

watch(isInlineTranslationEnabled, (enabled) => {
    if (!enabled) {
        selectedTranslationPointers.value = [];
    }
});

const toggleHistoryMenu = () => {
    if (!selectedSummary.value) {
        return;
    }
    closeActionsMenu();
    closeTranslationMenu();
    isHistoryMenuOpen.value = !isHistoryMenuOpen.value;
};

const toggleActionsMenu = () => {
    closeHistoryMenu();
    closeTranslationMenu();
    isActionsMenuOpen.value = !isActionsMenuOpen.value;
};

const toggleTranslationMenu = () => {
    closeHistoryMenu();
    closeActionsMenu();
    isTranslationMenuOpen.value = !isTranslationMenuOpen.value;
};

const handleChooseNewTranslationLanguage = async (): Promise<void> => {
    closeTranslationMenu();
    await handleTranslatePage();
};

const handleSelectActiveLocale = (locale: string): void => {
    if (!selectedSummary.value || !availableLocales.value.includes(locale)) {
        return;
    }

    if (locale !== activeLocale.value) {
        activeLocale.value = locale;
    }

    closeTranslationMenu();
};

const handleToggleInlineTranslations = (): void => {
    isInlineTranslationEnabled.value = !isInlineTranslationEnabled.value;
    closeTranslationMenu();
};

const handleCreatePageFromActionsMenu = () => {
    closeActionsMenu();
    showCreatePageModal();
};

const handleSiteTypographyFromActionsMenu = () => {
    closeActionsMenu();
    builderRef.value?.openSiteTypographyPanel();
};

const handleSiteThemeFromActionsMenu = () => {
    closeActionsMenu();
    builderRef.value?.openSiteThemePanel();
};

/** Opens experiment settings for the currently selected page and locale. */
const openExperimentDialog = () => {
    void refreshExperiments();
    experimentReview.value = undefined;
    closeActionsMenu();
    actionsMenuRef.value?.querySelector("button")?.focus();
    isExperimentDialogOpen.value = true;
};

const handleDuplicateFromActionsMenu = () => {
    closeActionsMenu();
    showDuplicateModal();
};

const handleTranslateFromActionsMenu = () => {
    closeActionsMenu();
    handleTranslatePage();
};

const handleDeleteFromActionsMenu = () => {
    closeActionsMenu();
    handleDeletePage();
};

const handleHistoryMenuSelection = async (historyId: string): Promise<void> => {
    await handleSelectHistory(historyId);
    closeHistoryMenu();
};

async function handleDeletePage(): Promise<void> {
    if (isDeletePending.value || !selectedSummary.value) {
        return;
    }

    const target = selectedSummary.value;
    const label = target.title || target.path;

    let confirmed = true;
    if (props.confirmDelete) {
        confirmed = await props.confirmDelete(target);
    } else if (
        typeof window !== "undefined" &&
        typeof window.confirm === "function"
    ) {
        confirmed = window.confirm(
            `Delete page "${label}"? This action cannot be undone.`,
        );
    }

    if (!confirmed) {
        return;
    }

    try {
        isDeletePending.value = true;
        saveError.value = null;

        await contentStore.deletePage(target.path, { locale: activeLocale.value });
        await contentStore.fetchIndex(true);

        emit("delete-success", target);
        feedback.value.success?.(`Page "${label}" deleted.`);

        const remaining = contentStore.index.data;
        stagedDocumentsByLocale.value = {};
        resetTranslationPersistenceState();
        translationScopeLabel.value = null;
        pendingTranslationPayload.value = null;
        translationConfigError.value = null;
        isTranslationConfigDialogOpen.value = false;
        isTranslationDialogOpen.value = false;
        resetTranslationState();
        lastSavedAt.value = null;
        if (remaining.length) {
            await openPageForEditing(remaining[0]!.path, true);
        } else {
            selectedTranslationPointers.value = [];
            selectedPath.value = null;
            hasLoadedInitialDocument.value = false;
            updateUnsavedState(false);
            emit("page-selected", null);
        }
    } catch (error: any) {
        const wrapped =
            error instanceof Error
                ? error
                : new Error(error?.message || "Failed to delete page.");
        emit("delete-error", wrapped);
        feedback.value.error?.(wrapped.message);
    } finally {
        isDeletePending.value = false;
    }
}

function closeCreateModal(): void {
    isCreateModalOpen.value = false;
}

const focusPropFromPreview = (payload: {
    uid: string;
    path: string;
    propPath: string;
    sectionId?: string;
    hint?: InlinePreviewPropHint;
}) => {
    if (
        !payload ||
        typeof payload.uid !== "string" ||
        typeof payload.path !== "string"
    ) {
        return;
    }

    const builder = builderRef.value;
    if (!builder || typeof builder.focusNodeProp !== "function") {
        return;
    }

    builder.focusNodeProp({
        uid: payload.uid,
        propPath: payload.propPath,
        sectionId: payload.sectionId,
        hint: payload.hint,
    });
};

defineExpose({
    openCreateModal: showCreatePageModal,
    refreshIndex: () => contentStore.fetchIndex(true),
    focusPropFromPreview,
});
</script>

<template>
    <div class="content-admin-workbench">
        <slot
            name="header"
            :title="title"
            :description="description"
                :open-create="showCreatePageModal"
        >
            <div class="content-admin-workbench__header">
                <div class="content-admin-workbench__header-copy">
                    <RichTooltip
                        :title="pagePickerTooltipTitle"
                        :description="pagePickerTooltipDescription"
                    >
                        <template #default="{ describedby }">
                            <button
                                type="button"
                                class="content-admin-workbench__path-trigger"
                                aria-label="Open page picker"
                                :aria-describedby="describedby"
                                @click="openPagePicker"
                            >
                                <span class="content-admin-workbench__path-text">
                                    {{ currentEditedPath }}
                                </span>
                                <span
                                    class="content-admin-workbench__path-caret"
                                    aria-hidden="true"
                                >
                                    ▾
                                </span>
                            </button>
                        </template>
                    </RichTooltip>
                </div>
                <div class="content-admin-workbench__header-actions">
                    <div
                        v-if="contentStore.canManageSite || availableLocales.length > 1"
                        ref="translationMenuRef"
                        class="content-admin-workbench__translation-menu"
                    >
                        <button
                            type="button"
                            class="content-admin-workbench__button content-admin-workbench__button--muted content-admin-workbench__translation-trigger"
                            :class="{ 'is-active': isTranslationMenuOpen }"
                            aria-label="Open translation tools"
                            aria-haspopup="menu"
                            :aria-expanded="isTranslationMenuOpen"
                            @click="toggleTranslationMenu"
                        >
                            <svg
                                class="content-admin-workbench__icon content-admin-workbench__icon--sm"
                                xmlns="http://www.w3.org/2000/svg"
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                            >
                                <path
                                    fill="currentColor"
                                    d="M12.9 15.7a14 14 0 0 0 2.45-5.2H18V8.5h-6V6.5h-2v2H4v2h9.3a11.8 11.8 0 0 1-1.8 3.75A14 14 0 0 1 10 12h-2.2a16.3 16.3 0 0 0 2.35 3.85L7.6 18.4 9 19.8l2.5-2.5 1.55 1.55.9-1.9-1.05-1.25ZM17.5 13h2L23 21h-2.1l-.7-1.8h-3.4l-.7 1.8H14l3.5-8Zm-.05 4.5h2.1l-1.05-2.85-1.05 2.85Z"
                                />
                            </svg>
                        </button>
                        <div
                            v-if="isTranslationMenuOpen"
                            class="content-admin-workbench__translation-dropdown"
                            role="menu"
                        >
                            <div
                                class="content-admin-workbench__translation-section"
                                role="none"
                            >
                                <div
                                    class="content-admin-workbench__translation-section-label"
                                >
                                    Current locale
                                </div>
                                <div
                                    class="content-admin-workbench__translation-locales"
                                    role="group"
                                    aria-label="Current locale"
                                >
                                    <button
                                        v-for="locale in availableLocales"
                                        :key="`active-locale-${locale}`"
                                        type="button"
                                        role="menuitemradio"
                                        class="content-admin-workbench__translation-locale"
                                        :class="{
                                            'is-active':
                                                locale === activeLocale,
                                        }"
                                        :aria-checked="
                                            locale === activeLocale
                                        "
                                        :disabled="!selectedSummary"
                                        @click="handleSelectActiveLocale(locale)"
                                    >
                                        <span
                                            v-if="getLocaleFlagSvg(locale)"
                                            class="content-admin-workbench__translation-locale-flag"
                                            v-html="getLocaleFlagSvg(locale)"
                                        />
                                        <span
                                            class="content-admin-workbench__translation-locale-code"
                                        >
                                            {{ locale }}
                                        </span>
                                    </button>
                                </div>
                            </div>
                            <button
                                v-if="translationLocaleOptions.length"
                                type="button"
                                role="menuitem"
                                class="content-admin-workbench__translation-item"
                                :disabled="
                                    isTranslationPending ||
                                    !!selectedHistoryId
                                "
                                @click="handleChooseNewTranslationLanguage"
                            >
                                Translate to
                            </button>
                            <button
                                v-if="contentStore.canManageSite"
                                type="button"
                                role="menuitemcheckbox"
                                class="content-admin-workbench__translation-item content-admin-workbench__translation-item--toggle"
                                :aria-checked="isInlineTranslationEnabled"
                                @click="handleToggleInlineTranslations"
                            >
                                <span>Inline translations</span>
                                <span
                                    class="content-admin-workbench__translation-switch"
                                    :class="{
                                        'is-on': isInlineTranslationEnabled,
                                    }"
                                    aria-hidden="true"
                                />
                            </button>
                        </div>
                    </div>
                    <div
                        v-if="contentStore.canManageSite"
                        ref="historyMenuRef"
                        class="content-admin-workbench__history-menu"
                    >
                        <button
                            type="button"
                            class="content-admin-workbench__button content-admin-workbench__button--muted content-admin-workbench__history-trigger"
                            :class="{ 'is-active': isHistoryMenuOpen }"
                            :disabled="!selectedSummary"
                            :aria-expanded="isHistoryMenuOpen"
                            aria-haspopup="menu"
                            aria-label="History"
                            title="History"
                            @click="toggleHistoryMenu"
                        >
                            <svg
                                class="content-admin-workbench__icon content-admin-workbench__icon--sm"
                                xmlns="http://www.w3.org/2000/svg"
                                viewBox="0 0 16 16"
                                aria-hidden="true"
                            >
                                <path d="M0 0h16v16H0z" fill="none" />
                                <g fill="currentColor">
                                    <path d="M8.515 1.019A7 7 0 0 0 8 1V0a8 8 0 0 1 .589.022zm2.004.45a7 7 0 0 0-.985-.299l.219-.976q.576.129 1.126.342zm1.37.71a7 7 0 0 0-.439-.27l.493-.87a8 8 0 0 1 .979.654l-.615.789a7 7 0 0 0-.418-.302zm1.834 1.79a7 7 0 0 0-.653-.796l.724-.69q.406.429.747.91zm.744 1.352a7 7 0 0 0-.214-.468l.893-.45a8 8 0 0 1 .45 1.088l-.95.313a7 7 0 0 0-.179-.483m.53 2.507a7 7 0 0 0-.1-1.025l.985-.17q.1.58.116 1.17zm-.131 1.538q.05-.254.081-.51l.993.123a8 8 0 0 1-.23 1.155l-.964-.267q.069-.247.12-.501m-.952 2.379q.276-.436.486-.908l.914.405q-.24.54-.555 1.038zm-.964 1.205q.183-.183.35-.378l.758.653a8 8 0 0 1-.401.432z" />
                                    <path d="M8 1a7 7 0 1 0 4.95 11.95l.707.707A8.001 8.001 0 1 1 8 0z" />
                                    <path d="M7.5 3a.5.5 0 0 1 .5.5v5.21l3.248 1.856a.5.5 0 0 1-.496.868l-3.5-2A.5.5 0 0 1 7 9V3.5a.5.5 0 0 1 .5-.5" />
                                </g>
                            </svg>
                        </button>

                        <div
                            v-if="isHistoryMenuOpen"
                            class="content-admin-workbench__history-dropdown"
                            role="menu"
                        >
                            <div class="history-menu">
                                <div class="history-menu__header">
                                    <span>History</span>
                                </div>
                                <div v-if="historyError" class="history-menu__error">
                                    {{ historyError }}
                                </div>
                                <div
                                    v-else-if="isHistoryLoading"
                                    class="history-menu__hint"
                                >
                                    Loading history…
                                </div>
                                <div v-else class="history-menu__list" role="none">
                                    <button
                                        type="button"
                                        role="menuitem"
                                        class="history-menu__item"
                                        :class="{
                                            'is-active': !selectedHistoryId,
                                        }"
                                        @click="handleHistoryMenuSelection('')"
                                    >
                                        Current version
                                    </button>
                                    <template v-if="historyEntries.length">
                                        <button
                                            v-for="entry in historyEntries"
                                            :key="entry.id"
                                            type="button"
                                            role="menuitem"
                                            class="history-menu__item"
                                            :class="{
                                                'is-active':
                                                    entry.id === selectedHistoryId,
                                            }"
                                            @click="
                                                handleHistoryMenuSelection(entry.id)
                                            "
                                        >
                                            {{ formatHistoryLabel(entry.timestamp) }}
                                        </button>
                                    </template>
                                    <p
                                        v-else
                                        class="history-menu__hint"
                                    >
                                        No history available yet.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div
                        ref="actionsMenuRef"
                        class="content-admin-workbench__actions-menu"
                    >
                        <button
                            type="button"
                            class="content-admin-workbench__button content-admin-workbench__button--muted content-admin-workbench__actions-trigger"
                            :class="{ 'is-active': isActionsMenuOpen }"
                            :aria-expanded="isActionsMenuOpen"
                            aria-haspopup="menu"
                            aria-label="Open actions menu"
                            @click="toggleActionsMenu"
                        >
                            <svg
                                class="content-admin-workbench__icon content-admin-workbench__icon--sm"
                                xmlns="http://www.w3.org/2000/svg"
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                            >
                                <path fill="currentColor" d="M7 10l5 5l5-5z" />
                            </svg>
                        </button>
                        <div
                            v-if="isActionsMenuOpen"
                            class="content-admin-workbench__actions-dropdown"
                            role="menu"
                        >
                            <button
                                type="button"
                                role="menuitem"
                                class="content-admin-workbench__actions-item"
                                @click="handleCreatePageFromActionsMenu"
                            >
                                New Page
                            </button>
                            <button
                                v-if="contentStore.canManageSite"
                                type="button"
                                role="menuitem"
                                class="content-admin-workbench__actions-item"
                                :disabled="!selectedSummary"
                                @click="handleSiteTypographyFromActionsMenu"
                            >
                                Site Typography
                            </button>
                            <button
                                v-if="contentStore.canManageSite"
                                type="button"
                                role="menuitem"
                                class="content-admin-workbench__actions-item"
                                :disabled="!selectedSummary"
                                @click="handleSiteThemeFromActionsMenu"
                            >
                                Site Theme
                            </button>
                            <button
                                v-if="runtimeConfig.public.content?.experiments?.enabled === true"
                                type="button"
                                role="menuitem"
                                class="content-admin-workbench__actions-item"
                                :disabled="!selectedSummary || !!selectedHistoryId"
                                @click="openExperimentDialog"
                            >
                                A/B testing <span v-if="!runningError">· {{ runningExperiments.length }} running</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                class="content-admin-workbench__actions-item"
                                :disabled="isDuplicatePending || !selectedSummary"
                                @click="handleDuplicateFromActionsMenu"
                            >
                                Duplicate
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                class="content-admin-workbench__actions-item"
                                :disabled="!canRenameSelectedUrl"
                                @click="handleRenameUrlFromActionsMenu"
                            >
                                {{ isRenameUrlPending ? "Renaming..." : "Rename URL" }}
                            </button>
                            <button
                                v-if="contentStore.canManageSite"
                                type="button"
                                role="menuitem"
                                class="content-admin-workbench__actions-item"
                                :disabled="
                                    isTranslationPending ||
                                    !translationLocaleOptions.length ||
                                    !!selectedHistoryId
                                "
                                @click="handleTranslateFromActionsMenu"
                            >
                                {{ isTranslationPending ? "Translating..." : "Translate" }}
                            </button>
                            <button
                                type="button"
                                role="menuitemcheckbox"
                                class="content-admin-workbench__actions-item content-admin-workbench__actions-item--toggle"
                                :aria-checked="forcePreviewMotion"
                                :disabled="!selectedSummary"
                                @click="
                                    forcePreviewMotion = !forcePreviewMotion;
                                    closeActionsMenu();
                                "
                            >
                                <span>Render Animations</span>
                                <span
                                    class="content-admin-workbench__translation-switch"
                                    :class="{ 'is-on': forcePreviewMotion }"
                                    aria-hidden="true"
                                />
                            </button>
                            <button
                                v-if="contentStore.canManageSite"
                                type="button"
                                role="menuitem"
                                class="content-admin-workbench__actions-item content-admin-workbench__actions-item--danger"
                                :disabled="isDeletePending || !selectedSummary"
                                @click="handleDeleteFromActionsMenu"
                            >
                                Delete
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </slot>

        <div
            v-if="
                !isFocusedEditActive &&
                (indexError || (!isIndexLoading && !hasPages))
            "
            class="content-admin-workbench__panel"
        >
            <div class="content-admin-workbench__panel-controls">
                <div v-if="indexError" class="content-admin-workbench__error">
                    <svg
                        class="content-admin-workbench__icon content-admin-workbench__icon--md"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                    >
                        <path
                            fill="currentColor"
                            d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8Zm1-5h-2v-2h2Zm0-4h-2V7h2Z"
                        />
                    </svg>
                    <span>{{ indexError }}</span>
                </div>
                <div v-else-if="!isIndexLoading && !hasPages" class="content-admin-workbench__hint">
                    No pages available yet. Create one to get started.
                </div>
            </div>
        </div>

        <div
            v-if="isPagePickerOpen"
            class="content-admin-workbench__modal content-admin-workbench__page-picker"
            role="dialog"
            aria-modal="true"
            aria-labelledby="content-page-picker-title"
            @keydown.esc="closePagePicker"
        >
            <div class="modal__backdrop" @click="closePagePicker"></div>
            <div class="modal__panel modal__panel--page-picker">
                <header class="modal__header page-picker__header">
                    <div>
                        <p class="page-picker__eyebrow">Open page</p>
                        <h2
                            id="content-page-picker-title"
                            class="modal__title"
                        >
                            Search content pages
                        </h2>
                        <p class="modal__subtitle">
                            Open a page directly inside this builder workbench.
                        </p>
                    </div>
                    <button
                        type="button"
                        class="modal__close"
                        aria-label="Close page picker"
                        @click="closePagePicker"
                    >
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="1em"
                            height="1em"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                        >
                            <path d="M0 0h24v24H0z" fill="none" />
                            <path
                                fill="currentColor"
                                d="m6.4 18.308l-.708-.708l5.6-5.6l-5.6-5.6l.708-.708l5.6 5.6l5.6-5.6l.708.708l-5.6 5.6l5.6 5.6l-.708.708l-5.6-5.6z"
                            />
                        </svg>
                    </button>
                </header>

                <label class="page-picker__search">
                    <svg
                        class="content-admin-workbench__icon content-admin-workbench__icon--sm content-admin-workbench__icon--muted"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                    >
                        <path
                            fill="currentColor"
                            d="M9.5 3A6.5 6.5 0 0 1 16 9.5c0 1.61-.59 3.09-1.47 4.24l5.06 5.06-1.41 1.41-5.06-5.06A6.5 6.5 0 1 1 9.5 3m0 2A4.5 4.5 0 1 0 14 9.5 4.5 4.5 0 0 0 9.5 5Z"
                        />
                    </svg>
                    <input
                        ref="pagePickerSearchInputRef"
                        v-model="pagePickerQuery"
                        type="search"
                        placeholder="Search by URL, title, SEO title, or description"
                    />
                </label>

                <div class="page-picker__summary">
                    <span>
                        Showing {{ filteredPagePickerPages.length }} of
                        {{ totalPagesCount }} pages
                    </span>
                    <button
                        v-if="pagePickerQuery"
                        type="button"
                        class="page-picker__clear"
                        @click="pagePickerQuery = ''"
                    >
                        Clear
                    </button>
                </div>

                <div class="page-picker__table-wrap">
                    <table class="page-picker__table">
                        <thead>
                            <tr>
                                <th>URL</th>
                                <th>Title</th>
                                <th>Status</th>
                                <th>Updated</th>
                                <th class="page-picker__actions-col">
                                    Actions
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-if="isIndexLoading">
                                <td colspan="5" class="page-picker__empty">
                                    Loading pages…
                                </td>
                            </tr>
                            <tr v-else-if="!filteredPagePickerPages.length">
                                <td colspan="5" class="page-picker__empty">
                                    No pages match the current search.
                                </td>
                            </tr>
                            <tr
                                v-for="page in filteredPagePickerPages"
                                :key="page.id"
                                tabindex="0"
                                class="page-picker__row"
                                :class="{
                                    'is-current':
                                        toBasePath(page.path) === selectedPath,
                                }"
                                @click="openPageFromPicker(page.path)"
                                @keyup.enter="openPageFromPicker(page.path)"
                            >
                                <td class="page-picker__path">
                                    {{ page.path }}
                                </td>
                                <td>
                                    {{
                                        page.seoTitle ||
                                        page.title ||
                                        "Untitled page"
                                    }}
                                </td>
                                <td>
                                    <span
                                        class="page-picker__status"
                                        :class="'page-picker__status--' + (page.publicationState || 'published')"
                                    >
                                        {{ page.publicationState || "published" }}
                                    </span>
                                </td>
                                <td>{{ formatTimestamp(page.updatedAt) || "—" }}</td>
                                <td class="page-picker__actions">
                                    <button
                                        type="button"
                                        class="page-picker__open"
                                        @click.stop="
                                            openPageFromPicker(page.path)
                                        "
                                    >
                                        Open
                                    </button>
                                    <a
                                        class="page-picker__view"
                                        :href="publicRouteForPath(page.path)"
                                        target="_blank"
                                        rel="noopener"
                                        @click.stop
                                    >
                                        View
                                    </a>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </div>

        <div class="content-admin-workbench__editor">
            <div
                v-if="
                    !isFocusedEditActive &&
                    ((selectedSummary && !isDefaultActiveLocale) ||
                        stagedLocaleCount > 0)
                "
                class="editor-header__status-line"
            >
                <span
                    v-if="selectedSummary && !isDefaultActiveLocale"
                    class="editor-header__status"
                >
                    Missing localized values: {{ missingLocalizedCount }}
                </span>
                <span v-if="stagedLocaleCount > 0" class="editor-header__status">
                    Staged locales: {{ stagedLocaleCount }}
                </span>
            </div>

            <div class="content-admin-workbench__editor-body">
                <div class="content-admin-workbench__editor-canvas">
                    <div v-if="saveError" class="editor-canvas__error">
                        {{ saveError }}
                    </div>

                    <div v-if="selectedDocument">
                        <div
                            v-if="!hidePreview"
                            class="editor-canvas__preview-label"
                        >
                            <h2 class="preview-title">Preview</h2>
                            <p class="preview-subtitle">
                                Rendered output of the current content document.
                            </p>
                        </div>
                        <div
                            ref="workbenchRef"
                            class="editor-canvas__workbench"
                            :class="{
                                'editor-canvas__workbench--full': hidePreview,
                            }"
                        >
                            <BuilderWorkbench
                                ref="builderRef"
                                :initial-document="selectedDocument"
                                :hide-preview="hidePreview"
                                :key="selectedDocument.id"
                                :class="{
                                    'builder-workbench--save-clearance':
                                        focusedEditorNeedsSaveClearance,
                                }"
                                :search-query="builderSearchQuery"
                                :show-translate-section="
                                    isInlineTranslationEnabled
                                "
                                :on-save-focused-edit="runtimeConfig.public.content?.experiments?.enabled ? undefined : handleFocusedEditorSave"
                                :selected-translation-pointers="
                                    selectedTranslationPointers
                                "
                                @document-change="handleDocumentChange"
                                @document-preview-change="
                                    handleDocumentPreviewChange
                                "
                                @font-preview-change="handleFontPreviewChange"
                                @theme-preview-change="handleThemePreviewChange"
                                @translate-scope="handleTranslateScope"
                                @update:selected-translation-pointers="
                                    handleSelectedTranslationPointersUpdate
                                "
                                @node-focus="handleNodeFocus"
                                @focused-edit-change="
                                    (isActive) =>
                                        (isFocusedEditActive = isActive)
                                "
                                @update:search-query="
                                    (value) => (builderSearchQuery = value)
                                "
                            />
                            <div
                                v-show="isSaveBarPositioned"
                                ref="saveBarRef"
                                class="content-admin-workbench__save-float"
                                :class="{
                                    'content-admin-workbench__save-float--raised':
                                        isFocusedEditActive,
                                    'content-admin-workbench__save-float--dragging':
                                        isSaveBarDragging,
                                    'content-admin-workbench__save-float--bouncing':
                                        isSaveBarBouncing,
                                }"
                                :style="saveBarStyle"
                            >
                                <div class="content-admin-workbench__save-bar">
                                    <span
                                        class="content-admin-workbench__save-drag-grip"
                                        aria-hidden="true"
                                        title="Drag Save bar · double-click to snap home"
                                        @pointerdown="handleSaveBarDragStart"
                                        @dblclick="handleSaveBarDragHandleDoubleClick"
                                    >
                                        <svg viewBox="0 0 12 18" focusable="false">
                                            <circle cx="3" cy="3" r="1" />
                                            <circle cx="9" cy="3" r="1" />
                                            <circle cx="3" cy="9" r="1" />
                                            <circle cx="9" cy="9" r="1" />
                                            <circle cx="3" cy="15" r="1" />
                                            <circle cx="9" cy="15" r="1" />
                                        </svg>
                                    </span>
                                    <RichTooltip
                                        :title="pendingChangeTooltipTitle"
                                        :description="pendingChangeTooltipDescription"
                                        placement="top"
                                        :max-width="360"
                                    >
                                        <template #default="{ describedby }">
                                            <span
                                                class="content-admin-workbench__save-status"
                                                tabindex="0"
                                                :aria-describedby="describedby"
                                            >
                                                <span
                                                    class="content-admin-workbench__save-status-dot"
                                                    :class="{
                                                        'is-pending': pendingChangeCount > 0,
                                                    }"
                                                    aria-hidden="true"
                                                />
                                                <template v-if="lastSavedExperiment && !pendingChangeCount && lastSavedExperiment.path === selectedPath && lastSavedExperiment.locale === activeLocale">
                                                    Variant B saved ·
                                                    <NuxtLink :to="{ path: '/admin/analytics', query: { experiment: lastSavedExperiment.id } }">View results</NuxtLink>
                                                </template>
                                                <template v-else>{{ pendingChangeStatus }}</template>
                                            </span>
                                        </template>
                                    </RichTooltip>
                                    <div
                                        v-if="pendingChangeCount > 0"
                                        class="content-admin-workbench__discard-control"
                                    >
                                        <button
                                            type="button"
                                            class="content-admin-workbench__discard-changes"
                                            :disabled="isSelectingPage"
                                            aria-label="Discard unsaved changes"
                                            title="Discard local changes and reload the saved page"
                                            @click="openDiscardChangesConfirm"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 512 512" aria-hidden="true">
                                                <path d="M0 0h512v512H0z" fill="none" />
                                                <path fill="currentColor" d="m150.79 479.797l-85.27-185.08c-3.13-6.79-.15-14.862 6.634-17.993l129.163-59.51c6.783-3.12 14.862-.15 17.987 6.646l85.283 185.067c3.13 6.802.15 14.863-6.646 18L168.79 486.43c-6.795 3.144-14.868.15-18-6.633m26.17-69.31l15.318-44.522l44.522 15.32l7.66-22.253l-44.523-15.318l15.325-44.522l-22.252-7.66l-15.325 44.516l-44.515-15.324l-7.66 22.258l44.516 15.324l-15.324 44.522zm106.07-211.05c47.9-85.625-53.11-105.304-102.586-62.593l-38.9 51.353C105.95 210 97.853 175.98 109.226 158.424l54.106-73.515l97.158-52.146c7.108-5.2 17.838-8.133 32.767-8.445l194.467 1.463l.866 112.044l-107.304-7.725c1.818 43.394-42.734 53.08-66.683 106.905l-13.813 46.38c-30.217-10.16-41.29-34.367-17.76-83.95zm-129.828-3.077l39.046-51.33c12.434-10.477 29.51-17.675 46.92-17.375c-15.264 16.008-20.158 25.557-23.475 39.046c-8 19.775-17.74 29.69-30.366 23.296c-10.712 10.322-21.412 14.87-32.125 6.364z" />
                                            </svg>
                                        </button>
                                        <div
                                            v-if="isDiscardChangesConfirmOpen"
                                            class="content-admin-workbench__discard-popover"
                                            role="alertdialog"
                                            aria-label="Discard local changes"
                                        >
                                            <strong>Discard local changes?</strong>
                                            <p>Reload the latest saved page.</p>
                                            <div class="content-admin-workbench__discard-popover-actions">
                                                <button type="button" @click="closeDiscardChangesConfirm">
                                                    Keep editing
                                                </button>
                                                <button type="button" @click="handleDiscardDocumentChanges">
                                                    Discard
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                <button
                                    v-if="runtimeConfig.public.content?.experiments?.enabled && !selectedHistoryId && selectedSummary?.publicationState === 'published'"
                                    type="button"
                                    class="content-admin-workbench__button"
                                    :disabled="isSavePending || isSelectingPage || !pendingBodyChanges.length"
                                    @click="openEditedExperiment"
                                >Save A/B</button>
                                <button
                                    type="button"
                                    class="content-admin-workbench__button content-admin-workbench__button--primary"
                                    :class="[
                                        ui.saveButton,
                                        'content-admin-workbench__button--save-pulse',
                                        {
                                            'content-admin-workbench__button--save-confirmed':
                                                isSaveConfirmed,
                                        },
                                    ]"
                                    :disabled="isSavePending || !selectedSummary"
                                    @click="handleSaveDocument"
                                >
                                    <svg
                                        v-if="isSavePending"
                                        class="content-admin-workbench__icon content-admin-workbench__icon--sm content-admin-workbench__spinner"
                                        xmlns="http://www.w3.org/2000/svg"
                                        viewBox="0 0 24 24"
                                        aria-hidden="true"
                                    >
                                        <path
                                            fill="currentColor"
                                            d="M12 4V2a10 10 0 1 1-10 10h2a8 8 0 1 0 8-8Z"
                                        />
                                    </svg>
                                    <span>{{ isSavePending ? "Saving…" : isSaveConfirmed ? "✓ Saved" : "Save" }}</span>
                                </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div v-else class="editor-canvas__placeholder">
                        Select a page to begin editing.
                    </div>
                </div>
            </div>
        </div>

        <ContentExperimentDialog
            v-if="isExperimentDialogOpen && selectedSummary"
            :key="currentEditedPath"
            :path="toBasePath(selectedSummary.path)"
            :locale="activeLocale"
            :i18n="contentI18nConfig"
            :pages="availablePages"
            :running="runningExperiments"
            :running-error="runningError"
            @changed="refreshExperiments"
            :review="experimentReview"
            @variant-saved="finishEditedExperiment"
            @close="isExperimentDialogOpen = false; experimentReview = undefined"
        />

        <Teleport to="body">
            <Transition name="fade">
                <div
                    v-if="isCreateModalOpen"
                    class="content-admin-workbench__modal"
                >
                    <div class="modal__backdrop" @click="closeCreateModal" />
                    <div class="modal__panel" role="dialog" aria-modal="true">
                        <div class="modal__header">
                            <div>
                                <h2 class="modal__title">Create New Page</h2>
                                <p class="modal__subtitle">
                                    Provide the basic page metadata to bootstrap
                                    the builder.
                                </p>
                            </div>
                            <button
                                type="button"
                                class="modal__close"
                                aria-label="Close"
                                @click="closeCreateModal"
                            >
                                <svg
                                    class="h-5 w-5"
                                    xmlns="http://www.w3.org/2000/svg"
                                    viewBox="0 0 24 24"
                                    aria-hidden="true"
                                >
                                    <path
                                        fill="currentColor"
                                        d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12Z"
                                    />
                                </svg>
                            </button>
                        </div>

                        <form
                            class="modal__form"
                            @submit.prevent="handleCreatePage"
                        >
                            <div class="modal__field">
                                <label for="new-page-path">Page path</label>
                                <input
                                    id="new-page-path"
                                    v-model="newPageForm.path"
                                    type="text"
                                    required
                                    placeholder="/about"
                                />
                            </div>

                            <div class="modal__field">
                                <label for="new-page-title">Title</label>
                                <input
                                    id="new-page-title"
                                    v-model="newPageForm.title"
                                    type="text"
                                    required
                                    placeholder="Page title"
                                />
                            </div>

                            <div class="modal__field-grid">
                                <div class="modal__field">
                                    <label for="new-page-seo-title"
                                        >SEO title</label
                                    >
                                    <input
                                        id="new-page-seo-title"
                                        v-model="newPageForm.seoTitle"
                                        type="text"
                                        placeholder="SEO title"
                                    />
                                </div>
                                <div class="modal__field">
                                    <label for="new-page-seo-description"
                                        >SEO description</label
                                    >
                                    <input
                                        id="new-page-seo-description"
                                        v-model="newPageForm.seoDescription"
                                        type="text"
                                        placeholder="SEO description."
                                    />
                                </div>
                            </div>

                            <div class="modal__field">
                                <label for="new-page-seo-image"
                                    >Social image URL (absolute)</label
                                >
                                <input
                                    id="new-page-seo-image"
                                    v-model="newPageForm.seoImage"
                                    type="url"
                                    placeholder="https://example.com/og-image.jpg"
                                />
                            </div>

                            <div class="modal__field">
                                <label for="new-page-meta"
                                    >Meta JSON (optional)</label
                                >
                                <textarea
                                    id="new-page-meta"
                                    v-model="newPageForm.meta"
                                    rows="3"
                                ></textarea>
                            </div>

                            <div v-if="createPageError" class="modal__error">
                                {{ createPageError }}
                            </div>

                            <div class="modal__actions">
                                <button
                                    type="button"
                                    class="content-admin-workbench__button content-admin-workbench__button--muted"
                                    :class="ui.modalCancelButton"
                                    @click="closeCreateModal"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    class="content-admin-workbench__button content-admin-workbench__button--primary"
                                    :class="ui.modalSaveButton"
                                    :disabled="isCreatingPage"
                                >
                                    <svg
                                        v-if="isCreatingPage"
                                        class="content-admin-workbench__icon content-admin-workbench__icon--sm content-admin-workbench__spinner"
                                        xmlns="http://www.w3.org/2000/svg"
                                        viewBox="0 0 24 24"
                                        aria-hidden="true"
                                    >
                                        <path
                                            fill="currentColor"
                                            d="M12 4V2a10 10 0 1 1-10 10h2a8 8 0 1 0 8-8Z"
                                        />
                                    </svg>
                                    <span>{{
                                        isCreatingPage ? "Saving…" : "Save Page"
                                    }}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            </Transition>
        </Teleport>

        <Teleport to="body">
            <Transition name="fade">
                <div
                    v-if="isDuplicateModalOpen"
                    class="content-admin-workbench__modal"
                >
                    <div class="modal__backdrop" @click="closeDuplicateModal" />
                    <div class="modal__panel" role="dialog" aria-modal="true">
                        <div class="modal__header">
                            <div>
                                <h2 class="modal__title">Duplicate Page</h2>
                                <p class="modal__subtitle">
                                    Adjust the metadata for the duplicated page.
                                </p>
                            </div>
                            <button
                                type="button"
                                class="modal__close"
                                aria-label="Close"
                                @click="closeDuplicateModal"
                            >
                                <svg
                                    class="h-5 w-5"
                                    xmlns="http://www.w3.org/2000/svg"
                                    viewBox="0 0 24 24"
                                    aria-hidden="true"
                                >
                                    <path
                                        fill="currentColor"
                                        d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12Z"
                                    />
                                </svg>
                            </button>
                        </div>

                        <form
                            class="modal__form"
                            @submit.prevent="handleDuplicatePage"
                        >
                            <div class="modal__field">
                                <label for="duplicate-page-path"
                                    >Page path</label
                                >
                                <input
                                    id="duplicate-page-path"
                                    v-model="duplicatePageForm.path"
                                    type="text"
                                    required
                                    placeholder="/about-copy"
                                />
                            </div>

                            <div class="modal__field">
                                <label for="duplicate-page-title">Title</label>
                                <input
                                    id="duplicate-page-title"
                                    v-model="duplicatePageForm.title"
                                    type="text"
                                    required
                                />
                            </div>

                            <div class="modal__field-grid">
                                <div class="modal__field">
                                    <label for="duplicate-page-seo-title"
                                        >SEO title</label
                                    >
                                    <input
                                        id="duplicate-page-seo-title"
                                        v-model="duplicatePageForm.seoTitle"
                                        type="text"
                                    />
                                </div>
                                <div class="modal__field">
                                    <label for="duplicate-page-seo-description"
                                        >SEO description</label
                                    >
                                    <input
                                        id="duplicate-page-seo-description"
                                        v-model="
                                            duplicatePageForm.seoDescription
                                        "
                                        type="text"
                                    />
                                </div>
                            </div>

                            <div class="modal__field">
                                <label for="duplicate-page-seo-image"
                                    >Social image URL (absolute)</label
                                >
                                <input
                                    id="duplicate-page-seo-image"
                                    v-model="duplicatePageForm.seoImage"
                                    type="url"
                                    placeholder="https://example.com/og-image.jpg"
                                />
                            </div>

                            <div class="modal__field">
                                <label for="duplicate-page-meta"
                                    >Meta JSON (optional)</label
                                >
                                <textarea
                                    id="duplicate-page-meta"
                                    v-model="duplicatePageForm.meta"
                                    rows="3"
                                ></textarea>
                            </div>

                            <div class="modal__components-block">
                                <div class="modal__components-header">
                                    <span class="modal__section-title"
                                        >Components to duplicate</span
                                    >
                                    <p class="modal__section-subtitle">
                                        Uncheck components to exclude them from
                                        the cloned page.
                                    </p>
                                </div>
                                <div
                                    v-if="duplicateNodes.length"
                                    class="modal__components-list"
                                >
                                    <label
                                        v-for="node in duplicateNodes"
                                        :key="node.key"
                                        class="modal__components-item"
                                        :style="{
                                            '--component-indent':
                                                getDuplicateNodeIndent(node),
                                        }"
                                    >
                                        <input
                                            class="modal__components-checkbox"
                                            type="checkbox"
                                            :checked="node.selected"
                                            @change="
                                                handleDuplicateNodeToggle(
                                                    node.key,
                                                    $event,
                                                )
                                            "
                                        />
                                        <span class="modal__components-label">
                                            {{ node.label }}
                                        </span>
                                        <code class="modal__components-code">
                                            {{ node.component }}
                                        </code>
                                    </label>
                                </div>
                                <p v-else class="modal__components-empty">
                                    This page does not contain any components.
                                </p>
                            </div>

                            <div v-if="duplicatePageError" class="modal__error">
                                <svg
                                    class="content-admin-workbench__icon content-admin-workbench__icon--sm"
                                    xmlns="http://www.w3.org/2000/svg"
                                    viewBox="0 0 24 24"
                                    aria-hidden="true"
                                >
                                    <path
                                        fill="currentColor"
                                        d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8Zm1-5h-2v-2h2Zm0-4h-2V7h2Z"
                                    />
                                </svg>
                                <span>{{ duplicatePageError }}</span>
                            </div>

                            <div class="modal__actions">
                                <button
                                    type="button"
                                    class="content-admin-workbench__button content-admin-workbench__button--muted"
                                    :class="ui.modalCancelButton"
                                    @click="closeDuplicateModal"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    class="content-admin-workbench__button content-admin-workbench__button--primary"
                                    :class="ui.modalSaveButton"
                                    :disabled="isDuplicatePending"
                                >
                                    <svg
                                        v-if="isDuplicatePending"
                                        class="content-admin-workbench__icon content-admin-workbench__icon--sm content-admin-workbench__spinner"
                                        xmlns="http://www.w3.org/2000/svg"
                                        viewBox="0 0 24 24"
                                        aria-hidden="true"
                                    >
                                        <path
                                            fill="currentColor"
                                            d="M12 4V2a10 10 0 1 1-10 10h2a8 8 0 1 0 8-8Z"
                                        />
                                    </svg>
                                    <span>{{
                                        isDuplicatePending
                                            ? "Duplicating…"
                                            : "Duplicate page"
                                    }}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            </Transition>
        </Teleport>

        <Teleport to="body">
            <Transition name="fade">
                <div
                    v-if="isTranslationConfigDialogOpen"
                    class="content-admin-workbench__modal"
                >
                    <div
                        class="modal__backdrop"
                        @click="closeTranslationConfigDialog"
                    />
                    <div
                        class="modal__panel modal__panel--translation modal__panel--translation-config"
                        role="dialog"
                        aria-modal="true"
                    >
                        <div class="modal__header">
                            <div>
                                <h2 class="modal__title">Start translation</h2>
                                <p class="modal__subtitle">
                                    {{ translationConfigModalSubtitle }}
                                </p>
                            </div>
                            <button
                                type="button"
                                class="modal__close"
                                aria-label="Close"
                                :disabled="isTranslationPending"
                                @click="closeTranslationConfigDialog"
                            >
                                <svg
                                    class="h-5 w-5"
                                    xmlns="http://www.w3.org/2000/svg"
                                    viewBox="0 0 24 24"
                                    aria-hidden="true"
                                >
                                    <path
                                        fill="currentColor"
                                        d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12Z"
                                    />
                                </svg>
                            </button>
                        </div>

                        <div class="translation-config__content">
                            <div
                                v-if="pendingSelectedScopeCount > 0"
                                class="translation-config__selection-summary"
                            >
                                <div class="translation-config__selection-copy">
                                    <p class="translation-config__selection-title">
                                        Selected fields
                                    </p>
                                    <p class="translation-config__selection-text">
                                        {{ pendingSelectedScopeCount }} selected for
                                        translation.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    class="content-admin-workbench__button content-admin-workbench__button--muted translation-config__selection-clear"
                                    :disabled="isTranslationPending"
                                    @click="clearPendingTranslationSelection"
                                >
                                    Clear selection
                                </button>
                            </div>

                            <label class="translation-config__field">
                                <span class="translation-config__label">
                                    Source locale
                                </span>
                                <select
                                    v-model="translationSourceLocale"
                                    class="translation-config__select"
                                    :disabled="isTranslationPending"
                                >
                                    <option
                                        v-for="locale in availableLocales"
                                        :key="`source-${locale}`"
                                        :value="locale"
                                    >
                                        {{ getLocaleLabel(locale) }} ({{ locale }})
                                    </option>
                                </select>
                            </label>

                            <label class="translation-config__field">
                                <div class="translation-config__targets-header">
                                    <span class="translation-config__label">
                                        Destination locales
                                    </span>
                                    <div class="translation-config__target-actions">
                                        <button
                                            type="button"
                                            class="translation-config__target-action"
                                            :disabled="
                                                isTranslationPending ||
                                                !translationLocaleOptions.length
                                            "
                                            @click="
                                                translationTargetLocales = [
                                                    ...translationLocaleOptions,
                                                ]
                                            "
                                        >
                                            Select all
                                        </button>
                                        <button
                                            type="button"
                                            class="translation-config__target-action"
                                            :disabled="
                                                isTranslationPending ||
                                                !translationTargetLocales.length
                                            "
                                            @click="translationTargetLocales = []"
                                        >
                                            Clear
                                        </button>
                                    </div>
                                </div>
                                <div class="translation-config__targets">
                                    <label
                                        v-for="locale in translationLocaleOptions"
                                        :key="`target-${locale}`"
                                        class="translation-config__target-chip"
                                        :class="{
                                            'is-selected':
                                                translationTargetLocales.includes(
                                                    locale,
                                                ),
                                        }"
                                    >
                                        <input
                                            v-model="translationTargetLocales"
                                            type="checkbox"
                                            :value="locale"
                                            :disabled="isTranslationPending"
                                            class="translation-config__target-input"
                                        />
                                        <span
                                            v-if="getLocaleFlagSvg(locale)"
                                            class="translation-config__target-flag"
                                            v-html="getLocaleFlagSvg(locale)"
                                        />
                                        <span class="translation-config__target-label">
                                            {{ getLocaleLabel(locale) }}
                                        </span>
                                    </label>
                                </div>
                            </label>

                            <label class="translation-config__field">
                                <span class="translation-config__label">
                                    Overwrite mode
                                </span>
                                <select
                                    v-model="translationOverwriteMode"
                                    class="translation-config__select"
                                    :disabled="isTranslationPending"
                                >
                                    <option value="missing">Missing only</option>
                                    <option value="all">All values</option>
                                </select>
                            </label>
                        </div>

                        <div
                            v-if="translationConfigError"
                            class="modal__notice modal__notice--error"
                        >
                            {{ translationConfigError }}
                        </div>

                        <div class="modal__actions">
                            <button
                                type="button"
                                class="content-admin-workbench__button content-admin-workbench__button--muted"
                                :class="ui.modalCancelButton"
                                :disabled="isTranslationPending"
                                @click="closeTranslationConfigDialog"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                class="content-admin-workbench__button content-admin-workbench__button--primary"
                                :class="ui.modalSaveButton"
                                :disabled="
                                    isTranslationPending ||
                                    !translationTargetLocales.length
                                "
                                @click="confirmTranslationConfigAndRun"
                            >
                                Start translation
                            </button>
                        </div>
                    </div>
                </div>
            </Transition>
        </Teleport>

        <Teleport to="body">
            <Transition name="fade">
                <div
                    v-if="isTranslationDialogOpen && translationHasDialogContent"
                    class="content-admin-workbench__modal"
                >
                    <div
                        class="modal__backdrop"
                        @click="closeTranslationDialog"
                    />
                    <div
                        class="modal__panel modal__panel--translation modal__panel--translation-results"
                        role="dialog"
                        aria-modal="true"
                    >
                        <div class="modal__header">
                            <div>
                                <h2 class="modal__title">{{ translationModalTitle }}</h2>
                                <p class="modal__subtitle">
                                    {{ translationModalSubtitle }}
                                </p>
                            </div>
                            <button
                                type="button"
                                class="modal__close"
                                aria-label="Close"
                                :disabled="isTranslationPending"
                                @click="closeTranslationDialog"
                            >
                                <svg
                                    class="h-5 w-5"
                                    xmlns="http://www.w3.org/2000/svg"
                                    viewBox="0 0 24 24"
                                    aria-hidden="true"
                                >
                                    <path
                                        fill="currentColor"
                                        d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12Z"
                                    />
                                </svg>
                            </button>
                        </div>

                        <div class="translation-modal__body">
                            <div
                                v-if="translationNotice"
                                class="modal__notice"
                                :class="
                                    translationNotice.type === 'error'
                                        ? 'modal__notice--error'
                                        : 'modal__notice--success'
                                "
                            >
                                {{ translationNotice.message }}
                            </div>

                            <div
                                v-if="isTranslationPending"
                                class="editor-header__translation-progress"
                            >
                                <div class="editor-header__translation-progress-head">
                                    <strong>Translating selected scope</strong>
                                    <span>Please wait…</span>
                                </div>
                                <div class="editor-header__translation-progress-track">
                                    <div class="editor-header__translation-progress-bar" />
                                </div>
                            </div>

                            <div
                                v-if="translationLastResult"
                                class="editor-header__translation-report"
                            >
                                <span class="editor-header__translation-report-text">
                                    Source entries:
                                    {{ translationLastResult.report.totalSourceEntries }}.
                                    {{
                                        translationCompletedAtDisplay
                                            ? `Completed ${translationCompletedAtDisplay}.`
                                            : ""
                                    }}
                                </span>
                                <span
                                    v-if="translationReportTokenUsageText"
                                    class="editor-header__translation-report-text"
                                >
                                    Token usage: {{ translationReportTokenUsageText }}.
                                </span>
                                <div
                                    v-if="translationLastResult.report.keyPoints.length"
                                    class="translation-modal__key-points"
                                >
                                    <p class="translation-modal__key-points-title">Key points</p>
                                    <p
                                        v-for="(point, index) in translationLastResult.report.keyPoints"
                                        :key="`translation-point-${index}`"
                                        class="translation-modal__key-point"
                                    >
                                        {{ point }}
                                    </p>
                                </div>
                                <div class="translation-modal__locale-results">
                                    <div
                                        v-if="translationLocaleResults.length"
                                        class="translation-modal__tabs-head"
                                    >
                                        <div class="translation-modal__tabs">
                                            <button
                                                v-for="entry in translationLocaleResults"
                                                :key="`translation-tab-${entry.locale}`"
                                                type="button"
                                                class="translation-modal__tab"
                                                :class="{
                                                    'is-active':
                                                        activeTranslationLocaleResult?.locale ===
                                                        entry.locale,
                                                }"
                                                @click="selectedTranslationResultLocale = entry.locale"
                                            >
                                                <span>{{ entry.locale }}</span>
                                                <span
                                                    class="translation-modal__tab-status"
                                                    :class="
                                                        getTranslationLocalePersistState(entry).className
                                                    "
                                                >
                                                    {{
                                                        getTranslationLocalePersistState(entry).label
                                                    }}
                                                </span>
                                            </button>
                                        </div>
                                        <div class="translation-modal__tabs-actions">
                                            <button
                                                type="button"
                                                class="editor-header__translation-locale-button"
                                                :disabled="
                                                    isPersistAllTranslationsPending ||
                                                    !hasPersistableTranslationLocales
                                                "
                                                @click="persistAllTranslatedLocales"
                                            >
                                                {{
                                                    isPersistAllTranslationsPending
                                                        ? "Persisting all…"
                                                        : "Persist all"
                                                }}
                                            </button>
                                        </div>
                                    </div>

                                    <article
                                        v-if="activeTranslationLocaleResult"
                                        :key="`translation-result-${activeTranslationLocaleResult.locale}`"
                                        class="translation-modal__locale-card"
                                    >
                                        <div class="translation-modal__locale-head">
                                            <strong>{{
                                                activeTranslationLocaleResult.locale
                                            }}</strong>
                                            <div class="translation-modal__locale-head-status">
                                                <span
                                                    class="translation-modal__locale-status"
                                                    :class="
                                                        activeTranslationLocaleResult.status === 'ok'
                                                            ? 'translation-modal__locale-status--ok'
                                                            : 'translation-modal__locale-status--error'
                                                    "
                                                >
                                                    {{
                                                        activeTranslationLocaleResult.status === "ok"
                                                            ? `${activeTranslationLocaleResult.translatedCount} translated`
                                                            : "failed"
                                                    }}
                                                </span>
                                                <span
                                                    class="translation-modal__locale-persist-state"
                                                    :class="
                                                        getTranslationLocalePersistState(
                                                            activeTranslationLocaleResult,
                                                        ).className
                                                    "
                                                >
                                                    {{
                                                        getTranslationLocalePersistState(
                                                            activeTranslationLocaleResult,
                                                        ).label
                                                    }}
                                                </span>
                                            </div>
                                        </div>
                                        <p
                                            v-if="activeTranslationLocaleTokenUsageText"
                                            class="translation-modal__locale-token-usage"
                                        >
                                            Token usage:
                                            {{ activeTranslationLocaleTokenUsageText }}.
                                        </p>

                                        <div
                                            v-if="activeTranslationLocaleResult.status === 'ok'"
                                            class="translation-modal__locale-actions"
                                        >
                                            <button
                                                type="button"
                                                class="editor-header__translation-locale-button"
                                                :disabled="
                                                    isLocaleTranslationPersistPending(
                                                        activeTranslationLocaleResult.locale,
                                                    ) ||
                                                    isLocaleTranslationPersisted(
                                                        activeTranslationLocaleResult.locale,
                                                    )
                                                "
                                                @click="
                                                    persistTranslatedLocale(
                                                        activeTranslationLocaleResult.locale,
                                                    )
                                                "
                                            >
                                                {{
                                                    isLocaleTranslationPersistPending(
                                                        activeTranslationLocaleResult.locale,
                                                    )
                                                        ? `Persisting ${activeTranslationLocaleResult.locale}…`
                                                        : isLocaleTranslationPersisted(
                                                                activeTranslationLocaleResult.locale,
                                                            )
                                                            ? `Persisted ${activeTranslationLocaleResult.locale}`
                                                            : `Persist ${activeTranslationLocaleResult.locale}`
                                                }}
                                            </button>
                                            <button
                                                v-if="
                                                    isLocaleTranslationPersisted(
                                                        activeTranslationLocaleResult.locale,
                                                    )
                                                "
                                                type="button"
                                                class="editor-header__translation-locale-button"
                                                @click="
                                                    openTranslatedLocale(
                                                        activeTranslationLocaleResult.locale,
                                                    )
                                                "
                                            >
                                                Open {{ activeTranslationLocaleResult.locale }}
                                            </button>
                                        </div>

                                        <p
                                            v-if="activeTranslationLocaleResult.status !== 'ok'"
                                            class="translation-modal__locale-error"
                                        >
                                            {{
                                                activeTranslationLocaleResult.error ||
                                                "Unknown error"
                                            }}
                                        </p>

                                        <div
                                            v-if="
                                                activeTranslationLocaleResult.status === 'ok' &&
                                                Array.isArray(
                                                    activeTranslationLocaleResult.translations,
                                                ) &&
                                                activeTranslationLocaleResult.translations.length
                                            "
                                            class="translation-modal__translations"
                                        >
                                            <table class="translation-modal__translations-table">
                                                <thead>
                                                    <tr>
                                                        <th>Key</th>
                                                        <th>Original</th>
                                                        <th>Translation</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    <tr
                                                        v-for="(
                                                            translation, index
                                                        ) in activeTranslationLocaleResult.translations"
                                                        :key="`${activeTranslationLocaleResult.locale}-translation-${index}`"
                                                        class="translation-modal__translations-row"
                                                    >
                                                        <td class="translation-modal__translations-cell translation-modal__translations-cell--key">
                                                            <code class="translation-modal__translation-key">
                                                                {{ translation.key }}
                                                            </code>
                                                        </td>
                                                        <td class="translation-modal__translations-cell translation-modal__translations-cell--original">
                                                            <p class="translation-modal__translation-original">
                                                                {{
                                                                    translation.original &&
                                                                    translation.original.length
                                                                        ? translation.original
                                                                        : "—"
                                                                }}
                                                            </p>
                                                        </td>
                                                        <td class="translation-modal__translations-cell translation-modal__translations-cell--translation">
                                                            <textarea
                                                                class="translation-modal__translation-input"
                                                                rows="3"
                                                                :value="
                                                                    getTranslationDraftValue(
                                                                        activeTranslationLocaleResult.locale,
                                                                        translation.key,
                                                                        translation.value,
                                                                    )
                                                                "
                                                                :disabled="
                                                                    !isTranslationDraftEditable(
                                                                        activeTranslationLocaleResult.locale,
                                                                    )
                                                                "
                                                                @input="
                                                                    handleTranslationDraftInput(
                                                                        activeTranslationLocaleResult.locale,
                                                                        translation.key,
                                                                        $event,
                                                                    )
                                                                "
                                                            />
                                                            <p
                                                                v-if="
                                                                    isTranslationDraftChanged(
                                                                        activeTranslationLocaleResult.locale,
                                                                        translation.key,
                                                                        translation.value,
                                                                    )
                                                                "
                                                                class="translation-modal__translation-changed"
                                                            >
                                                                Edited locally. Persist to save this change.
                                                            </p>
                                                        </td>
                                                    </tr>
                                                </tbody>
                                            </table>
                                        </div>
                                        <p
                                            v-else-if="
                                                activeTranslationLocaleResult.status === 'ok'
                                            "
                                            class="translation-modal__translations-empty"
                                        >
                                            No translated keys returned for this locale.
                                        </p>

                                        <details class="translation-modal__debug-dump">
                                            <summary>Debug target doc body</summary>
                                            <pre>{{
                                                getTranslationLocaleDebugDump(
                                                    activeTranslationLocaleResult.locale,
                                                )
                                            }}</pre>
                                        </details>
                                    </article>
                                    <p
                                        v-else
                                        class="translation-modal__translations-empty"
                                    >
                                        No locale results available for this translation run.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div class="modal__actions">
                            <button
                                type="button"
                                class="content-admin-workbench__button content-admin-workbench__button--muted"
                                :class="ui.modalCancelButton"
                                :disabled="isTranslationPending"
                                @click="closeTranslationDialog"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            </Transition>
        </Teleport>
    </div>
</template>

<style scoped>
.content-admin-workbench {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-width: 0;
    overflow-x: clip;
}

.content-admin-workbench__button {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 1rem;
    border-radius: 0.375rem;
    border: 1px solid transparent;
    font-size: 0.875rem;
    font-weight: 600;
    line-height: 1.25rem;
    cursor: pointer;
    transition:
        background-color 0.2s ease,
        border-color 0.2s ease,
        box-shadow 0.2s ease,
        color 0.2s ease;
    outline: none;
}

.content-admin-workbench__button:disabled {
    cursor: not-allowed;
    opacity: 0.7;
}

.content-admin-workbench__button--primary {
    background-color: #2563eb;
    border-color: #2563eb;
    color: #ffffff;
    box-shadow: 0 1px 2px 0 rgba(15, 23, 42, 0.08);
}

.content-admin-workbench__button--primary:hover:not(:disabled) {
    background-color: #1d4ed8;
}

.content-admin-workbench__button--save-pulse {
    --save-pulse-duration: 520ms;
    --save-pulse-scale: 1.06;
    --save-ring-spread: 18px;
    --save-ring-opacity: 0.73;
    --save-confirm-hold: 1000ms;
    --save-ease: cubic-bezier(.34,1.56,.64,1);
    position: relative;
    isolation: isolate;
}

.content-admin-workbench__button--save-confirmed {
    background-color: #16986d;
    border-color: #16986d;
    animation: content-admin-workbench-save-pulse var(--save-pulse-duration)
        var(--save-ease);
}

.content-admin-workbench__button--save-confirmed:hover:not(:disabled) {
    background-color: #117d5a;
}

.content-admin-workbench__button--save-confirmed::after {
    content: "";
    position: absolute;
    inset: -2px;
    z-index: -1;
    border: 2px solid rgba(37, 99, 235, var(--save-ring-opacity));
    border-radius: inherit;
    pointer-events: none;
    animation: content-admin-workbench-save-ring var(--save-pulse-duration)
        ease-out;
}

@keyframes content-admin-workbench-save-pulse {
    0% {
        transform: scale(1);
    }

    38% {
        transform: scale(0.965);
    }

    65% {
        transform: scale(var(--save-pulse-scale));
    }

    100% {
        transform: scale(1);
    }
}

@keyframes content-admin-workbench-save-ring {
    0% {
        opacity: 0.8;
        box-shadow: 0 0 0 0 rgba(37, 99, 235, var(--save-ring-opacity));
    }

    100% {
        opacity: 0;
        box-shadow: 0 0 0 var(--save-ring-spread)
            rgba(37, 99, 235, 0);
    }
}

@media (prefers-reduced-motion: reduce) {
    .content-admin-workbench__button--save-confirmed,
    .content-admin-workbench__button--save-confirmed::after {
        animation: none;
    }

    .content-admin-workbench__save-float {
        transition: none;
    }

    .content-admin-workbench__save-float--bouncing {
        animation: none;
    }
}

.content-admin-workbench__button--primary:focus-visible {
    box-shadow:
        0 0 0 2px #ffffff,
        0 0 0 4px rgba(59, 130, 246, 0.75);
}

.content-admin-workbench__button--danger {
    background-color: #ffffff;
    border-color: #fecaca;
    color: #dc2626;
}

.content-admin-workbench__button--danger:hover:not(:disabled) {
    background-color: #fef2f2;
}

.content-admin-workbench__button--danger:focus-visible {
    box-shadow:
        0 0 0 2px #ffffff,
        0 0 0 4px rgba(248, 113, 113, 0.65);
}

.content-admin-workbench__button--muted {
    background-color: #ffffff;
    border-color: #d1d5db;
    color: #4b5563;
    font-weight: 500;
}

.content-admin-workbench__button--muted:hover:not(:disabled) {
    background-color: #f9fafb;
}

.content-admin-workbench__button--muted:focus-visible {
    border-color: #2563eb;
    box-shadow: 0 0 0 1px rgba(37, 99, 235, 0.35);
}

.content-admin-workbench__icon {
    display: block;
    flex-shrink: 0;
}

.content-admin-workbench__icon--sm {
    width: 1rem;
    height: 1rem;
}

.content-admin-workbench__icon--md {
    width: 1.25rem;
    height: 1.25rem;
}

.content-admin-workbench__icon--muted {
    color: #9ca3af;
}

@keyframes content-admin-workbench-spinner {
    to {
        transform: rotate(360deg);
    }
}

.content-admin-workbench__spinner {
    animation: content-admin-workbench-spinner 1s linear infinite;
}

.content-admin-workbench__header {
    padding: 0.5rem 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
}

@media (min-width: 1024px) {
    .content-admin-workbench__header {
        flex-direction: row;
        align-items: flex-start;
        justify-content: space-between;
    }
}

.content-admin-workbench__title {
    font-size: 1.5rem;
    font-weight: 600;
    color: #111827;
}

.content-admin-workbench__header-copy {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    align-items: center;
    gap: 0.75rem;
}

.content-admin-workbench__save-float {
    position: fixed;
    right: 1.5rem;
    bottom: 1.5rem;
    left: 1.5rem;
    z-index: 1600;
    transition:
        left 280ms cubic-bezier(.34,1.56,.64,1),
        top 280ms cubic-bezier(.34,1.56,.64,1),
        bottom 280ms cubic-bezier(.34,1.56,.64,1);
}

.content-admin-workbench__save-float--raised {
    bottom: 6rem;
}

.content-admin-workbench__save-float--dragging {
    transition: none;
    user-select: none;
}

.content-admin-workbench__save-float--bouncing {
    animation: content-admin-workbench-save-bar-bounce 420ms
        cubic-bezier(.34,1.56,.64,1);
}

@keyframes content-admin-workbench-save-bar-bounce {
    0% {
        transform: scale(1);
    }

    55% {
        transform: scale(1.025);
    }

    78% {
        transform: scale(.988);
    }

    100% {
        transform: scale(1);
    }
}

.content-admin-workbench__save-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-height: 4.25rem;
    border: 1px solid #d8e2ef;
    border-radius: 1rem;
    background: rgba(255, 255, 255, 0.94);
    box-shadow: 0 18px 34px -24px rgba(15, 23, 42, 0.38);
    padding: 0.55rem 0.75rem 0.55rem 1rem;
    backdrop-filter: blur(14px);
}

.content-admin-workbench__save-drag-grip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.4rem;
    height: 2.5rem;
    flex: 0 0 auto;
    border-radius: 0.5rem;
    color: #94a3b8;
    cursor: grab;
    touch-action: none;
    transition:
        background-color 160ms ease,
        color 160ms ease;
}

.content-admin-workbench__save-drag-grip:hover {
    background: #eff6ff;
    color: #2563eb;
}

.content-admin-workbench__save-float--dragging .content-admin-workbench__save-drag-grip {
    cursor: grabbing;
    background: #dbeafe;
    color: #1d4ed8;
}

.content-admin-workbench__save-drag-grip svg {
    width: 0.75rem;
    height: 1.125rem;
    fill: currentColor;
}

.content-admin-workbench__discard-changes {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
    flex: 0 0 auto;
    border: 1px solid #fecaca;
    border-radius: 0.55rem;
    background: #fff;
    color: #dc2626;
    cursor: pointer;
    transition:
        border-color 160ms ease,
        background-color 160ms ease,
        color 160ms ease;
}

.content-admin-workbench__discard-control {
    position: relative;
    display: inline-flex;
    flex: 0 0 auto;
}

.content-admin-workbench__discard-changes:hover:not(:disabled),
.content-admin-workbench__discard-changes:focus-visible {
    border-color: #fca5a5;
    background: #fff1f2;
    color: #be123c;
    outline: none;
}

.content-admin-workbench__discard-changes:disabled {
    cursor: wait;
    opacity: 0.55;
}

.content-admin-workbench__discard-changes svg {
    width: 1rem;
    height: 1rem;
}

.content-admin-workbench__discard-popover {
    position: absolute;
    right: 0;
    bottom: calc(100% + 0.65rem);
    z-index: 1;
    width: 15rem;
    border: 1px solid #fecaca;
    border-radius: 0.8rem;
    background: #ffffff;
    box-shadow: 0 16px 32px -18px rgba(15, 23, 42, 0.45);
    padding: 0.8rem;
    color: #1e293b;
}

.content-admin-workbench__discard-popover strong {
    display: block;
    color: #991b1b;
    font-size: 0.8rem;
    font-weight: 800;
}

.content-admin-workbench__discard-popover p {
    margin: 0.25rem 0 0;
    color: #64748b;
    font-size: 0.74rem;
    line-height: 1.35;
}

.content-admin-workbench__discard-popover-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.4rem;
    margin-top: 0.7rem;
}

.content-admin-workbench__discard-popover-actions button {
    border: 1px solid #cbd5e1;
    border-radius: 0.4rem;
    background: #ffffff;
    color: #475569;
    padding: 0.3rem 0.45rem;
    font: inherit;
    font-size: 0.7rem;
    font-weight: 800;
    cursor: pointer;
}

.content-admin-workbench__discard-popover-actions button:last-child {
    border-color: #dc2626;
    background: #dc2626;
    color: #ffffff;
}

.content-admin-workbench__discard-popover-actions button:hover,
.content-admin-workbench__discard-popover-actions button:focus-visible {
    outline: none;
    transform: translateY(-1px);
}

.content-admin-workbench__save-status {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
    color: #64748b;
    font-size: 0.875rem;
    font-weight: 750;
    line-height: 1.3;
    cursor: help;
    outline: none;
}

.content-admin-workbench__save-status:focus-visible {
    border-radius: 0.4rem;
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.18);
}

.content-admin-workbench__save-status-dot {
    width: 0.55rem;
    height: 0.55rem;
    flex: 0 0 auto;
    border-radius: 999px;
    background: #10b981;
    box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.11);
}

.content-admin-workbench__save-status-dot.is-pending {
    background: #f7931a;
    box-shadow: 0 0 0 4px rgba(247, 147, 26, 0.14);
}

@media (max-width: 640px) {
    .content-admin-workbench__save-float {
        right: 1rem;
        left: 1rem;
        bottom: 1rem;
    }

    .content-admin-workbench__save-bar {
        min-height: 4rem;
        padding: 0.5rem 0.65rem;
        gap: 0.55rem;
    }

    .content-admin-workbench__save-status {
        font-size: 0.78rem;
    }
}

.content-admin-workbench__path-trigger {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    max-width: 100%;
    gap: 0.45rem;
    border: 0;
    border-radius: 0.45rem;
    background: transparent;
    color: #111827;
    padding: 0.25rem 0.1rem;
    font: inherit;
    font-size: 1.5rem;
    font-weight: 700;
    line-height: 1.2;
    cursor: pointer;
}

.content-admin-workbench__path-trigger:hover,
.content-admin-workbench__path-trigger:focus-visible {
    color: #1d4ed8;
    outline: none;
}

.content-admin-workbench__path-trigger:focus-visible {
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.16);
}

.content-admin-workbench__path-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    text-decoration: underline;
    text-decoration-style: dotted;
    text-underline-offset: 0.28em;
    white-space: nowrap;
}

.content-admin-workbench__path-caret {
    flex: 0 0 auto;
    color: #64748b;
    font-size: 0.8rem;
    line-height: 1;
}

.content-admin-workbench__description {
    margin-top: 0.25rem;
    font-size: 0.875rem;
    color: #4b5563;
}

.content-admin-workbench__header-actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;
}

.content-admin-workbench__actions-menu {
    position: relative;
}

.content-admin-workbench__actions-trigger {
    min-width: 2.5rem;
    justify-content: center;
    padding-inline: 0.65rem;
}

.content-admin-workbench__actions-trigger.is-active {
    border-color: #94a3b8;
    background: #f8fafc;
    color: #0f172a;
}

.content-admin-workbench__actions-dropdown {
    position: absolute;
    top: calc(100% + 0.5rem);
    right: 0;
    z-index: 1250;
    display: grid;
    min-width: 250px;
    gap: 0.25rem;
    padding: 0.5rem;
    border: 1px solid #e2e8f0;
    border-radius: 0.65rem;
    background: #ffffff;
    box-shadow: 0 18px 40px -24px rgba(15, 23, 42, 0.45);
}

.content-admin-workbench__actions-item {
    display: inline-flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    border: 1px solid transparent;
    border-radius: 0.5rem;
    background: #ffffff;
    color: #0f172a;
    padding: 0.65rem 0.75rem;
    font-size: 0.86rem;
    font-weight: 700;
    text-align: left;
    cursor: pointer;
    transition:
        border-color 0.15s ease,
        color 0.15s ease,
        background-color 0.15s ease;
}

.content-admin-workbench__actions-item:hover:not(:disabled) {
    border-color: #dbeafe;
    background: #eff6ff;
    color: #1d4ed8;
}

.content-admin-workbench__actions-item:disabled {
    cursor: not-allowed;
    color: #94a3b8;
}

.content-admin-workbench__actions-item--danger {
    color: #b91c1c;
}

.content-admin-workbench__actions-item--danger:hover:not(:disabled) {
    border-color: #fecaca;
    background: #fef2f2;
    color: #991b1b;
}

.content-admin-workbench__translation-menu {
    position: relative;
}

.content-admin-workbench__translation-trigger {
    min-width: 2.5rem;
    justify-content: center;
    padding-inline: 0.65rem;
    color: #334155;
}

.content-admin-workbench__translation-trigger.is-active {
    border-color: #94a3b8;
    background: #f8fafc;
    color: #0f172a;
}

.content-admin-workbench__translation-dropdown {
    position: absolute;
    top: calc(100% + 0.5rem);
    right: 0;
    z-index: 1250;
    display: grid;
    min-width: 275px;
    gap: 0.25rem;
    padding: 0.5rem;
    border: 1px solid #e2e8f0;
    border-radius: 0.65rem;
    background: #ffffff;
    box-shadow: 0 18px 40px -24px rgba(15, 23, 42, 0.45);
}

.content-admin-workbench__translation-section {
    display: grid;
    gap: 0.45rem;
    padding: 0.35rem 0.35rem 0.55rem;
    border-bottom: 1px solid #e2e8f0;
    margin-bottom: 0.25rem;
}

.content-admin-workbench__translation-section-label {
    color: #64748b;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
}

.content-admin-workbench__translation-locales {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
}

.content-admin-workbench__translation-locale {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2rem;
    border: 1px solid #dbe3ef;
    border-radius: 999px;
    background: #ffffff;
    color: #334155;
    padding: 0.35rem 0.65rem;
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1;
}

.content-admin-workbench__translation-locale:hover:not(:disabled) {
    border-color: #bfdbfe;
    background: #eff6ff;
    color: #1d4ed8;
}

.content-admin-workbench__translation-locale.is-active {
    border-color: #2563eb;
    background: #2563eb;
    color: #ffffff;
}

.content-admin-workbench__translation-locale:disabled {
    cursor: not-allowed;
    opacity: 0.6;
}

.content-admin-workbench__translation-locale-flag {
    width: 1rem;
    height: 1rem;
    overflow: hidden;
    border-radius: 999px;
    flex: 0 0 auto;
}

.content-admin-workbench__translation-locale-flag :deep(svg) {
    display: block;
    width: 100%;
    height: 100%;
}

.content-admin-workbench__translation-item {
    display: inline-flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    border: 1px solid transparent;
    border-radius: 0.5rem;
    background: #ffffff;
    padding: 0.65rem 0.75rem;
    color: #1f2937;
    font-size: 0.9rem;
    font-weight: 600;
    text-align: left;
}

.content-admin-workbench__translation-item:hover:not(:disabled) {
    border-color: #dbeafe;
    background: #eff6ff;
    color: #1d4ed8;
}

.content-admin-workbench__translation-item:disabled {
    cursor: not-allowed;
    color: #94a3b8;
}

.content-admin-workbench__translation-item--toggle {
    align-items: center;
}

.content-admin-workbench__translation-switch {
    position: relative;
    flex: 0 0 auto;
    width: 2.2rem;
    height: 1.25rem;
    border-radius: 999px;
    background: #cbd5e1;
    transition: background-color 0.16s ease;
}

.content-admin-workbench__translation-switch::after {
    position: absolute;
    top: 0.2rem;
    left: 0.2rem;
    width: 0.85rem;
    height: 0.85rem;
    content: "";
    border-radius: 999px;
    background: #ffffff;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.2);
    transition: transform 0.16s ease;
}

.content-admin-workbench__translation-switch.is-on {
    background: #2563eb;
}

.content-admin-workbench__translation-switch.is-on::after {
    transform: translateX(0.95rem);
}

.content-admin-workbench__panel {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    border-radius: 0.75rem;
    border: 1px solid #e5e7eb;
    background-color: #ffffff;
    padding: 1rem;
    box-shadow: 0 10px 30px -15px rgba(15, 23, 42, 0.2);
}

.content-admin-workbench__panel-controls {
    display: flex;
    flex-direction: column;
    gap: 1rem;
}

@media (min-width: 1024px) {
    .content-admin-workbench__panel-controls {
        flex-direction: row;
        align-items: center;
        justify-content: space-between;
    }
}

.content-admin-workbench__error {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.875rem;
    color: #dc2626;
}

.content-admin-workbench__chip-list {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 3rem;
    overflow-x: auto;
    padding-bottom: 0.25rem;
}

.content-admin-workbench__chip {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: 9999px;
    border: 1px solid #e5e7eb;
    padding: 0.5rem 1rem;
    font-size: 0.875rem;
    font-weight: 500;
    color: #374151;
    background-color: #ffffff;
    transition:
        background-color 0.15s ease,
        border-color 0.15s ease,
        box-shadow 0.15s ease,
        color 0.15s ease;
    cursor: pointer;
    outline: none;
}

.content-admin-workbench__chip--active {
    border-color: #3b82f6;
    background-color: #eff6ff;
    color: #2563eb;
    box-shadow: 0 1px 2px 0 rgba(15, 23, 42, 0.05);
}

.content-admin-workbench__chip--inactive {
    border-color: #e5e7eb;
    background-color: #ffffff;
    color: #374151;
}

.content-admin-workbench__chip--inactive:hover {
    border-color: #93c5fd;
    color: #2563eb;
}

.content-admin-workbench__chip:focus-visible {
    box-shadow:
        0 0 0 2px #ffffff,
        0 0 0 4px rgba(59, 130, 246, 0.45);
}

.content-admin-workbench__hint {
    font-size: 0.875rem;
    color: #6b7280;
}

.content-admin-workbench__editor {
    position: relative;
    border-radius: 0.75rem;
    border: 1px solid #e5e7eb;
    background-color: #ffffff;
    box-shadow: 0 10px 30px -15px rgba(15, 23, 42, 0.16);
}

.editor-header__status {
    font-size: 0.75rem;
    color: #6b7280;
}

.editor-header__status--error,
.editor-header__status-error {
    color: #dc2626;
    font-weight: 500;
}

.editor-header__status--success {
    color: #0f766e;
    font-weight: 500;
}

.translation-config__content {
    display: flex;
    flex-direction: column;
    gap: 1rem;
}

.translation-config__selection-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    border: 1px solid #dbeafe;
    border-radius: 0.7rem;
    background: linear-gradient(180deg, #f8fbff 0%, #f1f5ff 100%);
    padding: 0.75rem 0.9rem;
}

.translation-config__selection-copy {
    display: grid;
    gap: 0.15rem;
}

.translation-config__selection-title {
    margin: 0;
    font-size: 0.8rem;
    font-weight: 700;
    color: #1e3a8a;
}

.translation-config__selection-text {
    margin: 0;
    font-size: 0.78rem;
    color: #475569;
}

.translation-config__selection-clear {
    padding: 0.38rem 0.65rem;
    white-space: nowrap;
}

.translation-config__field {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
}

.translation-config__label {
    font-size: 0.82rem;
    font-weight: 700;
    color: #334155;
}

.translation-config__targets-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
}

.translation-config__target-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
}

.translation-config__target-action {
    border: 1px solid #cbd5e1;
    border-radius: 999px;
    padding: 0.2rem 0.55rem;
    background: #ffffff;
    color: #334155;
    font-size: 0.7rem;
    font-weight: 700;
}

.translation-config__target-action:disabled {
    opacity: 0.6;
    cursor: default;
}

.translation-config__targets {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 0.55rem;
}

.translation-config__target-chip {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    border: 1px solid #cbd5e1;
    border-radius: 0.7rem;
    background: #ffffff;
    min-height: 2.65rem;
    padding: 0.55rem 0.65rem;
    color: #0f172a;
    cursor: pointer;
    transition:
        border-color 0.18s ease,
        box-shadow 0.18s ease,
        background-color 0.18s ease;
}

.translation-config__target-chip:hover {
    border-color: #93c5fd;
    box-shadow: 0 6px 16px -12px rgba(59, 130, 246, 0.85);
}

.translation-config__target-chip.is-selected {
    border-color: #3b82f6;
    background: #eff6ff;
}

.translation-config__target-input {
    width: 15px;
    height: 15px;
    margin: 0;
    flex-shrink: 0;
}

.translation-config__target-flag {
    width: 18px;
    height: 18px;
    border-radius: 999px;
    overflow: hidden;
    flex-shrink: 0;
}

.translation-config__target-flag :deep(svg) {
    width: 100%;
    height: 100%;
    display: block;
}

.translation-config__target-label {
    font-size: 0.82rem;
    font-weight: 700;
    color: #1e293b;
    line-height: 1.2;
}

.translation-config__select {
    min-width: 260px;
    width: fit-content;
    max-width: 100%;
    padding: 0.55rem 0.65rem;
    border: 1px solid #cbd5e1;
    border-radius: 0.6rem;
    background: #ffffff;
    color: #0f172a;
    font-size: 0.87rem;
    font-weight: 700;
}

.editor-header__status-line {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin-top: 0.5rem;
}

.editor-header__translation-progress {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    margin-top: 0.35rem;
    padding: 0.55rem 0.65rem;
    border-radius: 0.5rem;
    border: 1px solid #bfdbfe;
    background: #f1f7ff;
}

.editor-header__translation-progress-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    font-size: 0.75rem;
    color: #1e3a8a;
}

.editor-header__translation-progress-track {
    position: relative;
    overflow: hidden;
    height: 8px;
    border-radius: 999px;
    background: #dbeafe;
}

.editor-header__translation-progress-bar {
    position: absolute;
    top: 0;
    left: -40%;
    width: 40%;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #1d4ed8, #3b82f6);
    animation: editor-header-progress-slide 1.15s ease-in-out infinite;
}

@keyframes editor-header-progress-slide {
    0% {
        left: -40%;
    }
    50% {
        left: 35%;
    }
    100% {
        left: 100%;
    }
}

.editor-header__translation-progress-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    font-size: 0.72rem;
    color: #1e40af;
}

.modal__panel--translation .editor-header__translation-progress,
.modal__panel--translation .editor-header__translation-report {
    margin-top: 0;
}

.editor-header__translation-report {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: flex-start;
    gap: 0.75rem;
    margin-top: 0.35rem;
    padding: 0.45rem 0.6rem;
    border-radius: 0.5rem;
    border: 1px solid #dbeafe;
    background: #f8fbff;
}

.editor-header__translation-report-text {
    width: 100%;
    font-size: 0.75rem;
    color: #334155;
}

.editor-header__translation-report-locales {
    width: 100%;
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
}

.editor-header__translation-locale-button {
    border: 1px solid #93c5fd;
    border-radius: 0.45rem;
    background: #eff6ff;
    color: #1d4ed8;
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1;
    padding: 0.4rem 0.5rem;
    cursor: pointer;
}

.editor-header__translation-locale-button:disabled {
    border-color: #fecaca;
    background: #fff1f2;
    color: #b91c1c;
    cursor: not-allowed;
}

.editor-header__translation-errors {
    width: 100%;
    border-top: 1px dashed #bfdbfe;
    padding-top: 0.45rem;
}

.editor-header__translation-errors-title {
    margin: 0 0 0.2rem;
    font-size: 0.73rem;
    font-weight: 600;
    color: #9f1239;
}

.editor-header__translation-error-line {
    margin: 0;
    font-size: 0.72rem;
    color: #be123c;
    word-break: break-word;
}

.translation-modal__key-points {
    width: 100%;
    border-radius: 0.45rem;
    border: 1px solid #dbeafe;
    background: #f8fbff;
    padding: 0.5rem;
}

.translation-modal__key-points-title {
    margin: 0 0 0.3rem;
    font-size: 0.73rem;
    font-weight: 600;
    color: #1e3a8a;
}

.translation-modal__key-point {
    margin: 0.2rem 0 0;
    font-size: 0.72rem;
    color: #334155;
    word-break: break-word;
}

.translation-modal__locale-results {
    width: 100%;
    display: grid;
    gap: 0.55rem;
}

.translation-modal__tabs-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex-wrap: wrap;
}

.translation-modal__tabs {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
}

.translation-modal__tab {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    border: 1px solid #dbeafe;
    border-radius: 0.45rem;
    background: #ffffff;
    color: #1e293b;
    padding: 0.3rem 0.5rem;
    font-size: 0.74rem;
    font-weight: 600;
    cursor: pointer;
}

.translation-modal__tab.is-active {
    border-color: #93c5fd;
    background: #eff6ff;
    color: #1d4ed8;
}

.translation-modal__tab-status {
    border-radius: 999px;
    border: 1px solid transparent;
    padding: 0.05rem 0.35rem;
    font-size: 0.63rem;
    font-weight: 600;
    line-height: 1.1;
}

.translation-modal__tabs-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
}

.translation-modal__locale-card {
    border: 1px solid #dbeafe;
    border-radius: 0.5rem;
    background: #ffffff;
    padding: 0.55rem;
    display: grid;
    gap: 0.45rem;
}

.translation-modal__locale-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
}

.translation-modal__locale-head-status {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
}

.translation-modal__locale-status {
    font-size: 0.7rem;
    font-weight: 600;
    border-radius: 999px;
    padding: 0.15rem 0.45rem;
    border: 1px solid transparent;
}

.translation-modal__locale-status--ok {
    color: #0f766e;
    background: #f0fdfa;
    border-color: #99f6e4;
}

.translation-modal__locale-status--error {
    color: #b91c1c;
    background: #fff1f2;
    border-color: #fecaca;
}

.translation-modal__locale-persist-state {
    font-size: 0.7rem;
    font-weight: 600;
    border-radius: 999px;
    padding: 0.15rem 0.45rem;
    border: 1px solid transparent;
    line-height: 1.1;
}

.translation-modal__locale-persist-state--persisted {
    color: #0f766e;
    background: #f0fdfa;
    border-color: #99f6e4;
}

.translation-modal__locale-persist-state--pending {
    color: #1d4ed8;
    background: #eff6ff;
    border-color: #bfdbfe;
}

.translation-modal__locale-persist-state--staged {
    color: #475569;
    background: #f8fafc;
    border-color: #cbd5e1;
}

.translation-modal__locale-persist-state--error {
    color: #b91c1c;
    background: #fff1f2;
    border-color: #fecaca;
}

.translation-modal__locale-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    flex-wrap: wrap;
}

.translation-modal__locale-token-usage {
    margin: 0;
    font-size: 0.73rem;
    color: #334155;
    word-break: break-word;
}

.translation-modal__locale-error {
    margin: 0;
    font-size: 0.74rem;
    color: #be123c;
    word-break: break-word;
}

.translation-modal__translations {
    border: 1px solid #e2e8f0;
    border-radius: 0.45rem;
    background: #f8fafc;
    max-height: 420px;
    overflow: auto;
}

.translation-modal__translations-table {
    width: 100%;
    min-width: 900px;
    border-collapse: collapse;
}

.translation-modal__translations-table th {
    position: sticky;
    top: 0;
    z-index: 1;
    text-align: left;
    font-size: 0.74rem;
    font-weight: 700;
    color: #0f172a;
    background: #eff6ff;
    padding: 0.55rem 0.6rem;
    border-bottom: 1px solid #bfdbfe;
}

.translation-modal__translations-row {
    border-top: 1px solid #e2e8f0;
}

.translation-modal__translations-cell {
    vertical-align: top;
    padding: 0.5rem 0.6rem;
}

.translation-modal__translations-cell--key {
    width: 16%;
}

.translation-modal__translations-cell--original {
    width: 34%;
}

.translation-modal__translations-cell--translation {
    width: 50%;
}

.translation-modal__translation-key {
    font-size: 0.68rem;
    color: #1d4ed8;
    background: #eff6ff;
    border: 1px solid #bfdbfe;
    border-radius: 0.3rem;
    padding: 0.1rem 0.35rem;
    width: fit-content;
}

.translation-modal__translation-original {
    margin: 0;
    font-size: 0.9rem;
    color: #334155;
    white-space: pre-wrap;
    word-break: break-word;
    line-height: 1.45;
}

.translation-modal__translation-input {
    width: 100%;
    border-radius: 0.45rem;
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #1e293b;
    padding: 0.35rem 0.45rem;
    font-size: 0.95rem;
    line-height: 1.5;
    resize: vertical;
}

.translation-modal__translation-input:focus {
    outline: none;
    border-color: #93c5fd;
    box-shadow: 0 0 0 1px rgba(59, 130, 246, 0.25);
}

.translation-modal__translation-input:disabled {
    background: #f8fafc;
    color: #64748b;
}

.translation-modal__translation-changed {
    margin: 0;
    font-size: 0.68rem;
    color: #1d4ed8;
}

.translation-modal__translations-empty {
    margin: 0;
    font-size: 0.72rem;
    color: #64748b;
}

.translation-modal__debug-dump {
    border: 1px solid #e2e8f0;
    border-radius: 0.45rem;
    background: #f8fafc;
    overflow: hidden;
}

.translation-modal__debug-dump summary {
    cursor: pointer;
    list-style: none;
    user-select: none;
    margin: 0;
    padding: 0.45rem 0.5rem;
    font-size: 0.71rem;
    font-weight: 600;
    color: #334155;
    background: #eff6ff;
    border-bottom: 1px solid #dbeafe;
}

.translation-modal__debug-dump summary::-webkit-details-marker {
    display: none;
}

.translation-modal__debug-dump pre {
    margin: 0;
    padding: 0.5rem;
    max-height: 260px;
    overflow: auto;
    font-size: 0.67rem;
    line-height: 1.45;
    color: #0f172a;
    white-space: pre;
}

.content-admin-workbench__history-menu {
    position: relative;
}

.content-admin-workbench__history-trigger {
    min-width: 2.5rem;
    justify-content: center;
    padding-inline: 0.65rem;
}

.content-admin-workbench__history-trigger.is-active {
    border-color: #94a3b8;
    background: #f8fafc;
    color: #0f172a;
}

.content-admin-workbench__history-dropdown {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: 1250;
}

.history-menu {
    min-width: 220px;
    padding: 0.75rem;
    border: 1px solid #e5e7eb;
    border-radius: 0.5rem;
    background-color: #ffffff;
    box-shadow: 0 12px 30px -18px rgba(15, 23, 42, 0.35);
    display: grid;
    gap: 0.5rem;
}

.history-menu__header {
    font-weight: 600;
    font-size: 0.875rem;
    color: #111827;
}

.history-menu__list {
    display: grid;
    gap: 0.25rem;
}

.history-menu__item {
    width: 100%;
    text-align: left;
    padding: 0.5rem 0.75rem;
    border: 1px solid #e5e7eb;
    border-radius: 0.375rem;
    background: #ffffff;
    color: #111827;
    font-size: 0.875rem;
    cursor: pointer;
    transition:
        background-color 0.15s ease,
        border-color 0.15s ease,
        color 0.15s ease;
}

.history-menu__item:hover {
    border-color: #93c5fd;
    color: #2563eb;
    background-color: #f8fafc;
}

.history-menu__item.is-active {
    border-color: #2563eb;
    color: #2563eb;
    background-color: #eff6ff;
}

.history-menu__hint {
    font-size: 0.8125rem;
    color: #6b7280;
}

.history-menu__error {
    font-size: 0.875rem;
    color: #dc2626;
}

.content-admin-workbench__editor-body {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    width: min(100%, 800px);
    max-width: 800px;
    margin-left: auto;
    margin-right: 0;
    margin-bottom: 6rem;
    box-sizing: border-box;
    padding: 1.25rem;
}

.content-admin-workbench__editor-canvas {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    width: 100%;
}

.editor-canvas__error {
    border-radius: 0.5rem;
    border: 1px solid #fecaca;
    background-color: #fee2e2;
    color: #b91c1c;
    font-size: 0.875rem;
    padding: 0.75rem 1rem;
}

.editor-canvas__workbench {
    position: relative;
    border-radius: 0.75rem;
    background-color: #f9fafb;
    padding: 0;
    min-height: max(600px, calc(100dvh - 6rem));
}

.editor-canvas__workbench--full {
    min-height: max(600px, calc(100dvh - 6rem));
}

.editor-canvas__preview-label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
}

.preview-title {
    font-size: 1.125rem;
    font-weight: 600;
    color: #111827;
}

.preview-subtitle {
    font-size: 0.875rem;
    color: #6b7280;
}

.editor-canvas__placeholder {
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 0.75rem;
    border: 1px dashed #d1d5db;
    color: #6b7280;
    font-size: 0.875rem;
    min-height: 320px;
}

.content-admin-workbench__modal {
    position: fixed;
    inset: 0;
    z-index: 2100;
    display: flex;
    align-items: center;
    justify-content: center;
}

.modal__backdrop {
    position: absolute;
    inset: 0;
    background-color: rgba(0, 0, 0, 0.45);
}

.modal__panel {
    position: relative;
    z-index: 1;
    width: min(100% - 2rem, 32rem);
    border-radius: 0.75rem;
    background-color: #ffffff;
    padding: 1.5rem;
    box-shadow: 0 25px 50px -12px rgba(30, 64, 175, 0.35);
}

.modal__panel--page-picker {
    width: min(100% - 1.25rem, 70rem);
    max-height: min(calc(100vh - 1.25rem), 880px);
    max-height: min(calc(100dvh - 1.25rem), 880px);
    display: grid;
    grid-template-rows: auto auto auto minmax(0, 1fr);
    gap: 0.85rem;
    overflow: hidden;
    padding: 1.25rem;
}

.page-picker__header {
    margin-bottom: 0;
}

.page-picker__eyebrow {
    margin: 0 0 0.25rem;
    color: #64748b;
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
}

.page-picker__search {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    background: #ffffff;
    padding: 0.65rem 0.8rem;
}

.page-picker__search:focus-within {
    border-color: #f8931a;
    box-shadow: 0 0 0 3px rgba(248, 147, 26, 0.14);
}

.page-picker__search input {
    width: 100%;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: #111827;
    font-size: 0.95rem;
}

.page-picker__summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    color: #64748b;
    font-size: 0.78rem;
}

.page-picker__clear {
    border: 0;
    background: transparent;
    color: #1d4ed8;
    font-size: 0.78rem;
    font-weight: 700;
    cursor: pointer;
}

.page-picker__table-wrap {
    min-height: 0;
    overflow: auto;
    border: 1px solid #e2e8f0;
    border-radius: 0.65rem;
    background: #ffffff;
}

.page-picker__table {
    width: 100%;
    min-width: 780px;
    border-collapse: collapse;
}

.page-picker__table th {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 0.65rem 0.75rem;
    border-bottom: 1px solid #e2e8f0;
    background: #f8fafc;
    color: #64748b;
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-align: left;
    text-transform: uppercase;
}

.page-picker__table td {
    padding: 0.7rem 0.75rem;
    border-top: 1px solid #f1f5f9;
    color: #334155;
    font-size: 0.86rem;
    vertical-align: middle;
}

.page-picker__row {
    cursor: pointer;
}

.page-picker__row:hover,
.page-picker__row:focus-visible {
    background: #fff7ed;
    outline: none;
}

.page-picker__row.is-current {
    background: #eff6ff;
}

.page-picker__path {
    color: #0f172a;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas,
        "Liberation Mono", "Courier New", monospace;
    font-weight: 800;
    white-space: nowrap;
}

.page-picker__status {
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    border: 1px solid transparent;
    padding: 0.15rem 0.5rem;
    font-size: 0.72rem;
    font-weight: 700;
    text-transform: capitalize;
}

.page-picker__status--published {
    border-color: #99f6e4;
    background: #f0fdfa;
    color: #0f766e;
}

.page-picker__status--draft {
    border-color: #fed7aa;
    background: #fff7ed;
    color: #c2410c;
}

.page-picker__status--internal {
    border-color: #cbd5e1;
    background: #f1f5f9;
    color: #334155;
}

.page-picker__actions-col {
    width: 9.5rem;
}

.page-picker__actions {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    white-space: nowrap;
}

.page-picker__open,
.page-picker__view {
    border: 1px solid #cbd5e1;
    border-radius: 0.45rem;
    background: #ffffff;
    color: #1d4ed8;
    padding: 0.35rem 0.55rem;
    font-size: 0.76rem;
    font-weight: 800;
    line-height: 1;
    text-decoration: none;
    cursor: pointer;
}

.page-picker__open:hover,
.page-picker__view:hover {
    border-color: #bfdbfe;
    background: #eff6ff;
}

.page-picker__empty {
    padding: 1.5rem;
    text-align: center;
    color: #64748b;
}

.modal__panel--translation {
    width: min(100% - 2rem, 44rem);
    display: grid;
    gap: 0.75rem;
}

.modal__panel--translation-config {
    width: min(100% - 2rem, 56rem);
    padding: 1.75rem;
}

.modal__panel--translation-results {
    width: min(100% - 1rem, 82rem);
    max-height: min(calc(100vh - 1rem), 100%);
    max-height: min(calc(100dvh - 1rem), 100%);
    grid-template-rows: auto minmax(0, 1fr) auto;
    overflow: hidden;
}

.modal__panel--translation-results .modal__header {
    margin-bottom: 0;
}

.translation-modal__body {
    min-height: 0;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
    padding-right: 0.2rem;
}

.modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    margin-bottom: 1rem;
}

.modal__title {
    font-size: 1.125rem;
    font-weight: 600;
    color: #111827;
}

.modal__subtitle {
    margin-top: 0.25rem;
    font-size: 0.875rem;
    color: #6b7280;
}

.modal__close {
    border-radius: 0.5rem;
    padding: 0.25rem;
    color: #6b7280;
    transition: color 0.2s ease;
}

.modal__close:hover {
    color: #1f2937;
}

.modal__close:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.modal__notice {
    border-radius: 0.5rem;
    padding: 0.7rem 0.85rem;
    font-size: 0.82rem;
    line-height: 1.35;
    border: 1px solid transparent;
}

.modal__notice--success {
    border-color: #99f6e4;
    color: #0f766e;
    background: #f0fdfa;
}

.modal__notice--error {
    border-color: #fecaca;
    color: #b91c1c;
    background: #fef2f2;
}

.modal__form {
    display: grid;
    gap: 1rem;
}

.modal__field {
    display: grid;
    gap: 0.25rem;
}

.modal__field label {
    font-size: 0.875rem;
    font-weight: 500;
    color: #374151;
}

.modal__field input,
.modal__field textarea {
    width: 100%;
    border-radius: 0.5rem;
    border: 1px solid #d1d5db;
    padding: 0.5rem 0.75rem;
    font-size: 0.875rem;
    color: #111827;
    outline: none;
    transition:
        border-color 0.15s ease,
        box-shadow 0.15s ease;
    background-color: #ffffff;
}

.modal__field input:focus,
.modal__field textarea:focus {
    border-color: #2563eb;
    box-shadow: 0 0 0 1px rgba(37, 99, 235, 0.3);
}

.modal__components-block {
    display: grid;
    gap: 0.5rem;
}

.modal__components-header {
    display: grid;
    gap: 0.25rem;
}

.modal__section-title {
    font-size: 0.875rem;
    font-weight: 600;
    color: #1f2937;
}

.modal__section-subtitle {
    font-size: 0.75rem;
    color: #6b7280;
}

.modal__components-list {
    border-radius: 0.5rem;
    border: 1px solid #e5e7eb;
    background-color: #f9fafb;
    max-height: 14rem;
    overflow-y: auto;
}

.modal__components-item {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    padding-left: calc(0.75rem + var(--component-indent, 0rem));
    font-size: 0.875rem;
    color: #1f2937;
    border-top: 1px solid rgba(229, 231, 235, 0.8);
}

.modal__components-item:first-child {
    border-top: none;
}

.modal__components-checkbox {
    flex-shrink: 0;
}

.modal__components-label {
    flex: 1 1 auto;
    word-break: break-word;
}

.modal__components-code {
    font-size: 0.75rem;
    background-color: #e5e7eb;
    color: #111827;
    border-radius: 0.375rem;
    padding: 0.125rem 0.5rem;
}

.modal__components-empty {
    font-size: 0.75rem;
    color: #6b7280;
}

.modal__field-grid {
    display: grid;
    gap: 1rem;
}

@media (min-width: 1024px) {
    .modal__field-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

.modal__error {
    border-radius: 0.5rem;
    border: 1px solid #fecaca;
    background-color: #fee2e2;
    color: #b91c1c;
    font-size: 0.875rem;
    padding: 0.75rem 1rem;
}

.modal__actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.75rem;
}

.fade-enter-active,
.fade-leave-active {
    transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
    opacity: 0;
}
</style>
