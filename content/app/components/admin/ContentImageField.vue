<template>
    <div class="image-field">
        <div class="image-field__preview-shell">
            <button
                type="button"
                class="image-field__preview"
                data-image-field-open-library="true"
                :disabled="pending"
                @click="openLibrary('imagekit')"
            >
                <picture
                    v-if="shouldUsePicturePreview"
                    class="image-field__preview-picture"
                >
                    <source
                        v-for="source in responsivePicturePreviewSources"
                        :key="`${source.media}-${source.transforms}`"
                        :media="source.media"
                        :srcset="source.srcset"
                        :type="source.type"
                    />
                    <img :src="previewUrl" alt="" loading="lazy" />
                </picture>
                <img v-else-if="previewUrl" :src="previewUrl" alt="" loading="lazy" />
                <div v-else class="image-field__placeholder">
                    <strong>No image selected</strong>
                    <span>Click to browse</span>
                </div>
            </button>
            <button
                v-if="previewUrl && isImageKitPreviewSource"
                type="button"
                class="image-field__preview-tools"
                :aria-expanded="isImageKitPanelOpen ? 'true' : 'false'"
                aria-label="Toggle ImageKit adjustments"
                :disabled="pending"
                @click="isImageKitPanelOpen = !isImageKitPanelOpen"
            >
                <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    focusable="false"
                >
                    <path
                        d="M14.59 4.59 13.17 6l1.83 1.83 1.41-1.41a2 2 0 1 0-2.82-2.83ZM11.76 7.41 5 14.17V17h2.83l6.76-6.76-2.83-2.83Z"
                        fill="currentColor"
                    />
                    <path
                        d="M4 20h16v2H4z"
                        fill="currentColor"
                    />
                </svg>
            </button>
            <button
                v-if="previewUrl"
                type="button"
                class="image-field__preview-clear"
                aria-label="Clear image"
                :disabled="pending"
                @click="clearImage"
            >
                ✕
            </button>
        </div>

        <div
            v-if="previewUrl && isImageKitPreviewSource && isImageKitPanelOpen"
            class="image-field__imagekit-panel"
        >
            <div class="image-field__imagekit-header">
                <strong>ImageKit Adjustments</strong>
                <button
                    type="button"
                    class="image-field__button image-field__button--ghost"
                    @click="resetImageKitAdjustments"
                >
                    Reset
                </button>
            </div>
            <div v-if="isImageKitPanelOpen" class="image-field__imagekit-grid">
                <label class="image-field__imagekit-field">
                    <span>Width</span>
                    <input
                        v-model.trim="imageKitWidth"
                        type="number"
                        min="1"
                        inputmode="numeric"
                        placeholder="1000"
                    />
                </label>
                <label class="image-field__imagekit-field">
                    <span>Height</span>
                    <input
                        v-model.trim="imageKitHeight"
                        type="number"
                        min="1"
                        inputmode="numeric"
                        placeholder="Auto"
                    />
                </label>
                <label class="image-field__imagekit-field">
                    <span>Aspect Ratio</span>
                    <select v-model="imageKitAspectRatio">
                        <option value="">Auto</option>
                        <option value="1-1">1:1</option>
                        <option value="4-3">4:3</option>
                        <option value="16-9">16:9</option>
                        <option value="3-4">3:4</option>
                        <option value="9-16">9:16</option>
                    </select>
                </label>
                <label class="image-field__imagekit-field">
                    <span>Crop</span>
                    <select v-model="imageKitCropMode">
                        <option value="">Default</option>
                        <option value="maintain_ratio">Maintain ratio</option>
                        <option value="at_max">At max</option>
                        <option value="at_least">At least</option>
                        <option value="at_max_enlarge">At max enlarge</option>
                        <option value="force">Force</option>
                        <option value="pad_resize">Pad resize</option>
                        <option value="extract">Extract</option>
                    </select>
                </label>
                <label class="image-field__imagekit-field">
                    <span>Focus</span>
                    <select v-model="imageKitFocus">
                        <option value="">Auto</option>
                        <option value="center">Center</option>
                        <option value="top">Top</option>
                        <option value="bottom">Bottom</option>
                        <option value="left">Left</option>
                        <option value="right">Right</option>
                        <option value="face">Face</option>
                        <option value="object">Object</option>
                    </select>
                </label>
                <label class="image-field__imagekit-field">
                    <span>Zoom</span>
                    <input
                        v-model.trim="imageKitZoom"
                        type="number"
                        min="0.01"
                        step="0.01"
                        inputmode="decimal"
                        placeholder="1.00"
                    />
<!--                    <small>Use with object/face focus; &lt;1 zooms out, &gt;1 zooms in.</small>-->
                </label>
                <label class="image-field__imagekit-field">
                    <span>Quality</span>
                    <input
                        v-model.trim="imageKitQuality"
                        type="number"
                        min="1"
                        max="100"
                        inputmode="numeric"
                        placeholder="Auto"
                    />
                </label>
                <label class="image-field__imagekit-field">
                    <span>Format</span>
                    <select v-model="imageKitFormat">
                        <option value="">Unset</option>
                        <option value="auto">Auto</option>
                        <option value="avif">AVIF</option>
                        <option value="webp">WebP</option>
                        <option value="jpg">JPG</option>
                        <option value="png">PNG</option>
                    </select>
                </label>
            </div>
            <label v-if="isImageKitPanelOpen" class="image-field__imagekit-url">
                <span>Result URL (Preview)</span>
                <input :value="previewUrl" type="text" readonly />
            </label>
            <p v-if="isImageKitPanelOpen" class="image-field__hint">
                Preview transformations are applied live and do not change the
                stored source path.
            </p>
        </div>

        <div class="image-field__controls">
            <input
                v-model="localValue"
                type="text"
                class="image-field__input"
                :placeholder="placeholder"
                :disabled="pending"
                @change="commitValue"
                @blur="commitValue"
            />
        </div>

        <input
            ref="fileInputRef"
            type="file"
            accept="image/*"
            class="sr-only"
            @change="handleFileChange"
        />

        <input
            ref="localFileInputRef"
            type="file"
            accept="image/*"
            class="sr-only"
            @change="handleLocalFileChange"
        />

        <Transition name="fade">
            <div
                v-if="isLibraryOpen"
                class="image-field__library-backdrop"
                data-image-library
                @click.self="closeLibrary"
                @keydown.esc.prevent.stop="closeLibrary"
                tabindex="-1"
            >
                <div class="image-field__library">
                    <header class="image-field__library-header">
                        <div class="image-field__library-header-left">
                            <h3>{{ libraryTitle }}</h3>
                            <div class="image-field__library-tabs">
                                <button
                                    type="button"
                                    class="image-field__tab"
                                    :class="{
                                        'image-field__tab--active': !isLocalLibrary
                                    }"
                                    @click="setLibraryMode('imagekit')"
                                    :disabled="isLibraryLoading"
                                >
                                    ImageKit
                                </button>
                                <button
                                    type="button"
                                    class="image-field__tab"
                                    :class="{
                                        'image-field__tab--active': isLocalLibrary
                                    }"
                                    @click="setLibraryMode('local')"
                                    :disabled="isLibraryLoading"
                                >
                                    Local
                                </button>
                            </div>
                        </div>
                        <button
                            type="button"
                            class="image-field__close"
                            @click="closeLibrary"
                        >
                            ✕
                        </button>
                    </header>
                    <div class="image-field__library-controls">
                        <input
                            v-model="searchTerm"
                            type="search"
                            placeholder="Search by name, tag, or path"
                            @keyup.enter="searchLibrary"
                        />
                        <button
                            type="button"
                            class="image-field__button"
                            @click="searchLibrary"
                            :disabled="isLibraryLoading"
                        >
                            Search
                        </button>
                        <button
                            v-if="!isLocalLibrary"
                            type="button"
                            class="image-field__button"
                            @click="triggerUpload"
                            :disabled="isLibraryLoading || pending"
                        >
                            Upload
                        </button>
                        <button
                            v-if="isLocalLibrary"
                            type="button"
                            class="image-field__button image-field__button--primary"
                            @click="triggerLocalUpload"
                            :disabled="localUploadPending"
                        >
                            {{ localUploadPending ? "Uploading…" : "Upload Image" }}
                        </button>
                    </div>
                    <p
                        v-if="localUploadError"
                        class="image-field__error image-field__error--inline"
                    >
                        {{ localUploadError }}
                    </p>
                    <div
                        v-if="displayedCountLabel"
                        class="image-field__library-summary"
                    >
                        <span class="image-field__library-count">{{
                            displayedCountLabel
                        }}</span>
                    </div>
                    <div
                        ref="libraryBodyRef"
                        class="image-field__library-body"
                    >
                        <p v-if="libraryError" class="image-field__error">
                            {{ libraryError }}
                        </p>
                        <p
                            v-else-if="isLibraryLoading"
                            class="image-field__hint"
                        >
                            Loading images…
                        </p>
                        <p
                            v-else-if="libraryItems.length === 0"
                            class="image-field__hint"
                        >
                            No images found. Try uploading a new file.
                        </p>
                        <ul v-else class="image-field__library-grid">
                            <li
                                v-for="item in libraryItems"
                                :key="item.id"
                                class="image-field__library-card"
                            >
                                <div class="image-field__library-thumbnail">
                                    <button
                                        type="button"
                                        class="image-field__library-preview-trigger"
                                        :aria-label="`Preview ${item.name || item.filePath || 'image'}`"
                                        @click="openLibraryPreview(item)"
                                    >
                                        <img
                                            :src="item.thumbnailUrl || item.url"
                                            alt=""
                                            loading="lazy"
                                        />
                                    </button>
                                </div>
                                <div class="image-field__library-meta">
                                    <strong class="image-field__library-name">{{
                                        item.name || item.filePath
                                    }}</strong>
                                    <small class="image-field__library-path">{{
                                        item.filePath
                                    }}</small>
                                </div>
                                <div class="image-field__library-actions">
                                    <button
                                        type="button"
                                        class="image-field__button image-field__button--primary"
                                        @click="selectFromLibrary(item)"
                                    >
                                        Use Image
                                    </button>
                                    <button
                                        v-if="item.source === 'local' && item.canDelete"
                                        type="button"
                                        class="image-field__button image-field__button--danger"
                                        @click="deleteLocalImage(item)"
                                        :disabled="localDeletePending === item.id"
                                    >
                                        {{
                                            localDeletePending === item.id
                                                ? "Deleting…"
                                                : "Delete"
                                        }}
                                    </button>
                                </div>
                            </li>
                        </ul>
                        <div
                            v-if="canLoadMore"
                            class="image-field__library-load-more"
                        >
                            <button
                                type="button"
                                class="image-field__button image-field__button--ghost"
                                @click="loadMoreImages"
                                :disabled="isLibraryLoading"
                            >
                                {{ isLibraryLoading ? "Loading…" : "Load more" }}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </Transition>

        <Transition name="fade">
            <div
                v-if="previewLibraryItem"
                class="image-field__preview-backdrop"
                @click.self="closeLibraryPreview"
                @keydown.esc.prevent.stop="closeLibraryPreview"
                tabindex="-1"
            >
                <div
                    class="image-field__preview-dialog"
                    role="dialog"
                    aria-modal="true"
                    :aria-label="previewDialogTitle"
                >
                    <header class="image-field__preview-dialog-header">
                        <div class="image-field__preview-dialog-copy">
                            <h3>{{ previewLibraryItem.name || "Image preview" }}</h3>
                            <p v-if="previewLibraryItem.filePath">
                                {{ previewLibraryItem.filePath }}
                            </p>
                        </div>
                        <button
                            type="button"
                            class="image-field__close"
                            @click="closeLibraryPreview"
                        >
                            ✕
                        </button>
                    </header>
                    <div class="image-field__preview-dialog-body">
                        <img
                            :src="previewLibraryItem.url"
                            :alt="previewLibraryItem.name || previewLibraryItem.filePath || 'Image preview'"
                        />
                    </div>
                </div>
            </div>
        </Transition>

        <p v-if="error" class="image-field__error">{{ error }}</p>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch, nextTick } from "vue";
import { useRequestFetch, useRuntimeConfig } from "#imports";
import type {
    ComponentArrayItemField,
    ComponentPropSchema,
} from "#content/app/types/builder";
import type {
    ImageKitFile,
    ImageKitUploadResult,
} from "#imagekit/utils/imagekit-types";
import { useImageKit } from "#imagekit/composables/useImageKit";
import { useImageKitPublicConfig } from "#imagekit/composables/useImageKitPublicConfig";
import {
    extractImageKitTransformations,
    mergeImageKitTransformations,
    normalizeTransformInput,
    resolveImageKitUrl,
    withImageKitTransformations,
} from "#imagekit/utils/transform";

interface FieldContext {
    propKey: string;
    arrayIndex?: number;
    nestedFieldKey?: string;
    nestedIndex?: number;
}

interface Props {
    modelValue?: string;
    transformValue?: string;
    propDefinition: ComponentPropSchema | ComponentArrayItemField;
    fieldContext?: FieldContext;
}

type LibraryMode = "imagekit" | "local";

interface LocalImageResponse {
    success: boolean;
    images: Array<{
        name: string;
        filePath: string;
        url: string;
        size: number;
        updatedAt: string;
    }>;
    total: number;
    page: number;
    pageSize: number;
}

interface LibraryItem {
    id: string;
    name: string;
    filePath: string;
    url: string;
    thumbnailUrl?: string | null;
    source: LibraryMode;
    canDelete?: boolean;
    raw?: ImageKitFile | ImageKitUploadResult;
}

interface ResponsivePictureSourceConfig {
    media: string;
    transforms: string;
    type?: string;
}

interface ResponsivePicturePreviewSource extends ResponsivePictureSourceConfig {
    srcset: string;
}

const props = defineProps<Props>();
const emit = defineEmits<{
    (event: "update:modelValue", value: string | undefined): void;
    (event: "update:transformValue", value: string | undefined): void;
}>();

const runtimeConfig = useRuntimeConfig();
const publicImageKit = runtimeConfig.public?.imagekit as { folder?: string; urlEndpoint?: string } | undefined;
const { config: imageKitPublicConfig } = useImageKitPublicConfig();
const { uploadImage, getImageList } = useImageKit();
const requestFetch = useRequestFetch();

const localValue = ref(props.modelValue ?? "");
const error = ref<string | null>(null);
const pending = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);
const localFileInputRef = ref<HTMLInputElement | null>(null);
const libraryBodyRef = ref<HTMLElement | null>(null);

const isLibraryOpen = ref(false);
const isLibraryLoading = ref(false);
const libraryMode = ref<LibraryMode>("imagekit");
const libraryItems = ref<LibraryItem[]>([]);
const libraryError = ref<string | null>(null);
const localUploadError = ref<string | null>(null);
const previewLibraryItem = ref<LibraryItem | null>(null);
const searchTerm = ref("");
const DEFAULT_LIBRARY_LIMIT = 30;
const libraryLimit = ref<number>(DEFAULT_LIBRARY_LIMIT);
const libraryTotal = ref(0);
const libraryHasMore = ref(false);
const localUploadPending = ref(false);
const localDeletePending = ref<string | null>(null);
const imageKitWidth = ref("");
const imageKitHeight = ref("");
const imageKitAspectRatio = ref("");
const imageKitCropMode = ref("");
const imageKitFocus = ref("");
const imageKitZoom = ref("");
const imageKitQuality = ref("");
const imageKitFormat = ref("");
const isImageKitPanelOpen = ref(false);

const normalizeFolderName = (value?: string | null) => {
    if (!value) {
        return undefined;
    }
    const trimmed = value.trim();
    return trimmed ? trimmed.replace(/^\/+/, "") : undefined;
};

const defaultFolder = computed(() => {
    const publicFolder = normalizeFolderName(imageKitPublicConfig.value?.folder ?? publicImageKit?.folder);
    const serverFolder =
        import.meta.server ? normalizeFolderName((runtimeConfig as Record<string, any>)?.imagekit?.folder) : undefined;
    return publicFolder ?? serverFolder;
});

const folderHint = computed(() => {
    const candidate =
        props.propDefinition?.ui && typeof props.propDefinition.ui === "object"
            ? (props.propDefinition.ui as Record<string, unknown>).folder
            : undefined;
    const fromUi = normalizeFolderName(
        typeof candidate === "string" ? candidate : undefined,
    );
    return fromUi ?? defaultFolder.value ?? "content-editor";
});

const placeholder = computed(
    () => props.propDefinition?.description || "Enter ImageKit file path",
);

const urlEndpoint = computed(
    () => imageKitPublicConfig.value?.urlEndpoint || publicImageKit?.urlEndpoint || "",
);

const isLocalLibrary = computed(() => libraryMode.value === "local");
const libraryTitle = computed(() =>
    isLocalLibrary.value ? "Select Local Image" : "Select Image",
);
const previewDialogTitle = computed(() => {
    const name =
        previewLibraryItem.value?.name ||
        previewLibraryItem.value?.filePath ||
        "image";
    return `Preview ${name}`;
});
const responsivePictureSourceConfig = computed<ResponsivePictureSourceConfig[]>(
    () => {
        const uiDefinition =
            props.propDefinition?.ui && typeof props.propDefinition.ui === "object"
                ? (props.propDefinition.ui as Record<string, unknown>)
                : undefined;
        if (!uiDefinition || uiDefinition.usePicturePreview !== true) {
            return [];
        }

        const pictureSources = uiDefinition.pictureSources;
        if (!Array.isArray(pictureSources)) {
            return [];
        }

        const normalized = pictureSources
            .map((entry): ResponsivePictureSourceConfig | null => {
                if (!entry || typeof entry !== "object") {
                    return null;
                }

                const record = entry as Record<string, unknown>;
                const media =
                    typeof record.media === "string" ? record.media.trim() : "";
                const transforms =
                    typeof record.transforms === "string"
                        ? normalizeTransformInput(record.transforms) || ""
                        : "";
                const type = typeof record.type === "string" ? record.type.trim() : "";
                if (!media || !transforms) {
                    return null;
                }
                return {
                    media,
                    transforms,
                    type: type || undefined,
                };
            })
            .filter((entry): entry is ResponsivePictureSourceConfig => Boolean(entry));

        return normalized;
    },
);

const toPositiveNumber = (value: string) => {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return null;
    }
    return parsed;
};

const toPositiveDecimal = (value: string) => {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return null;
    }
    return parsed;
};

const imageKitTransformString = computed(() => {
    const transforms: string[] = [];

    const width = toPositiveNumber(imageKitWidth.value);
    if (width) {
        transforms.push(`w-${width}`);
    }

    const height = toPositiveNumber(imageKitHeight.value);
    if (height) {
        transforms.push(`h-${height}`);
    }

    if (imageKitAspectRatio.value) {
        transforms.push(`ar-${imageKitAspectRatio.value}`);
    }

    if (imageKitCropMode.value) {
        transforms.push(`c-${imageKitCropMode.value}`);
    }

    if (imageKitFocus.value) {
        transforms.push(`fo-${imageKitFocus.value}`);
    }

    const zoom = toPositiveDecimal(imageKitZoom.value);
    if (zoom) {
        transforms.push(`z-${zoom}`);
    }

    const quality = toPositiveNumber(imageKitQuality.value);
    if (quality) {
        transforms.push(`q-${Math.min(100, quality)}`);
    }

    if (imageKitFormat.value) {
        transforms.push(`f-${imageKitFormat.value}`);
    }

    return transforms.join(",");
});

const isImageKitPreviewSource = computed(() => {
    if (!localValue.value) {
        return false;
    }

    const resolved = resolveImageKitUrl(
        localValue.value,
        urlEndpoint.value || undefined,
    );
    const probe = withImageKitTransformations(resolved, {
        transformations: "w-1",
        endpoint: urlEndpoint.value || undefined,
    });

    return probe !== resolved;
});

const previewUrl = computed(() => buildPreviewUrl(localValue.value));
const responsivePicturePreviewSources = computed<ResponsivePicturePreviewSource[]>(
    () => {
        if (!isImageKitPreviewSource.value || !localValue.value) {
            return [];
        }
        return responsivePictureSourceConfig.value
            .map((source) => {
                const srcset = buildPreviewUrl(localValue.value, source.transforms);
                if (!srcset) {
                    return null;
                }
                return {
                    ...source,
                    srcset,
                };
            })
            .filter(
                (entry): entry is ResponsivePicturePreviewSource => Boolean(entry),
            );
    },
);
const shouldUsePicturePreview = computed(
    () =>
        Boolean(previewUrl.value) &&
        responsivePicturePreviewSources.value.length > 0,
);
const displayedCountLabel = computed(() => {
    const displayed = libraryItems.value.length;
    if (!displayed && !libraryTotal.value) {
        return "";
    }

    const sourceLabel = isLocalLibrary.value ? "local" : "ImageKit";
    if (libraryTotal.value <= 0) {
        return `Displaying ${displayed}${libraryHasMore.value ? "+" : ""} ${sourceLabel} images`;
    }

    if (libraryHasMore.value && displayed >= libraryTotal.value) {
        return `Displaying ${displayed}+ ${sourceLabel} images`;
    }

    return `Displaying ${displayed} of ${libraryTotal.value} ${sourceLabel} images`;
});
const canShowAll = computed(() => {
    return libraryTotal.value > 0 && libraryItems.value.length < libraryTotal.value;
});
const canLoadMore = computed(() => {
    return canShowAll.value || libraryHasMore.value;
});

const normalizeFolder = (value: unknown) => {
    if (typeof value !== "string") {
        return "";
    }
    return value.replace(/^\/+/, "");
};

const isImageKitPath = (value?: string | null) => {
    if (!value) {
        return false;
    }
    if (/^https?:\/\//i.test(value)) {
        return true;
    }
    const normalizedValue = normalizeFolder(value);
    const expectedFolder = normalizeFolder(folderHint.value);
    return normalizedValue.startsWith(expectedFolder);
};

function ensureAbsoluteUrl(value?: string | null) {
    if (!value) {
        return "";
    }

    if (/^(data:|blob:)/i.test(value)) {
        return value;
    }

    if (!isImageKitPath(value)) {
        return value;
    }

    const resolved = resolveImageKitUrl(value, urlEndpoint.value || undefined);
    return extractImageKitTransformations(
        resolved,
        urlEndpoint.value || undefined,
    ).source;
}

watch(
    () => props.modelValue,
    (next) => {
        if (next === undefined) {
            localValue.value = "";
            return;
        }

        const resolved = resolveImageKitUrl(
            next,
            urlEndpoint.value || undefined,
        );
        const extracted = extractImageKitTransformations(
            resolved,
            urlEndpoint.value || undefined,
        );
        const normalized = ensureAbsoluteUrl(extracted.source);

        if (normalized !== localValue.value) {
            localValue.value = normalized;
        }

        if (next !== normalized) {
            emit("update:modelValue", normalized || undefined);
        }

        if (
            (!props.transformValue || !props.transformValue.trim()) &&
            extracted.transformations.length
        ) {
            emit(
                "update:transformValue",
                extracted.transformations.join(","),
            );
        }
    },
    { immediate: true },
);

const parseImageKitTransformState = (value?: string | null) => {
    const tokens = (normalizeTransformInput(value ?? "") || "")
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);
    const byPrefix = new Map<string, string>();
    for (const token of tokens) {
        const normalized = token.replace(/^tr:/i, "");
        const separatorIndex = normalized.indexOf("-");
        if (separatorIndex === -1) {
            continue;
        }
        const prefix = normalized.slice(0, separatorIndex);
        const tokenValue = normalized.slice(separatorIndex + 1);
        if (!prefix || !tokenValue) {
            continue;
        }
        byPrefix.set(prefix, tokenValue);
    }

    imageKitWidth.value = byPrefix.get("w") ?? "";
    imageKitHeight.value = byPrefix.get("h") ?? "";
    imageKitAspectRatio.value = byPrefix.get("ar") ?? "";
    imageKitCropMode.value = byPrefix.get("c") ?? "";
    imageKitFocus.value = byPrefix.get("fo") ?? "";
    imageKitZoom.value = byPrefix.get("z") ?? "";
    imageKitQuality.value = byPrefix.get("q") ?? "";
    imageKitFormat.value = byPrefix.get("f") ?? "";
};

watch(
    () => props.transformValue,
    (next) => {
        parseImageKitTransformState(next);
    },
    { immediate: true },
);

function buildPreviewUrl(
    filePath?: string,
    baseTransforms: string = "w-1000,f-auto",
) {
    if (!filePath) {
        return "";
    }

    if (/^(data:|blob:)/i.test(filePath)) {
        return filePath;
    }

    if (!urlEndpoint.value && !/^https?:\/\//i.test(filePath) && isImageKitPath(filePath)) {
        return "";
    }

    const resolved = resolveImageKitUrl(
        filePath,
        urlEndpoint.value || undefined,
    );
    const previewTransforms =
        mergeImageKitTransformations(
            baseTransforms,
            imageKitTransformString.value,
        ) ||
        normalizeTransformInput(baseTransforms) ||
        "w-1000,f-auto";
    return withImageKitTransformations(resolved, {
        transformations: previewTransforms,
        endpoint: urlEndpoint.value || undefined,
    });
}

const resetImageKitAdjustments = () => {
    imageKitWidth.value = "";
    imageKitHeight.value = "";
    imageKitAspectRatio.value = "";
    imageKitCropMode.value = "";
    imageKitFocus.value = "";
    imageKitZoom.value = "";
    imageKitQuality.value = "";
    imageKitFormat.value = "";
};

const commitValue = () => {
    error.value = null;
    const normalized = ensureAbsoluteUrl(localValue.value);
    localValue.value = normalized;
    emit("update:modelValue", normalized);
};

watch(imageKitTransformString, () => {
    if (!isImageKitPreviewSource.value) {
        return;
    }
    const nextTransformValue = normalizeTransformInput(
        imageKitTransformString.value,
    );
    const currentTransformValue = normalizeTransformInput(
        props.transformValue || "",
    );
    if (nextTransformValue === currentTransformValue) {
        return;
    }
    emit("update:transformValue", nextTransformValue || undefined);
});

const clearImage = () => {
    if (typeof window !== "undefined") {
        const confirmed = window.confirm(
            "Remove the selected image from this field?",
        );
        if (!confirmed) {
            return;
        }
    }

    localValue.value = "";
    emit("update:transformValue", undefined);
    commitValue();
};

const triggerUpload = () => {
    fileInputRef.value?.click();
};

const triggerLocalUpload = () => {
    localUploadError.value = null;
    localFileInputRef.value?.click();
};

const mapImageKitItem = (
    item: ImageKitFile | ImageKitUploadResult,
): LibraryItem => {
    const filePath =
        ("filePath" in item && typeof item.filePath === "string"
            ? item.filePath
            : undefined) ?? "";
    const url = ensureAbsoluteUrl(
        ("url" in item && item.url) || filePath || "",
    );
    const id =
        ("fileId" in item && item.fileId) ||
        filePath ||
        ("name" in item && item.name) ||
        url ||
        `image-${Date.now()}`;

    return {
        id,
        name:
            ("name" in item && item.name) ||
            filePath ||
            url ||
            "Image",
        filePath: filePath || url,
        url,
        thumbnailUrl:
            ("thumbnailUrl" in item && item.thumbnailUrl) || undefined,
        source: "imagekit",
        raw: item,
    };
};

const mergeLibraryItems = (
    existingItems: LibraryItem[],
    nextItems: LibraryItem[],
) => {
    const seen = new Set(existingItems.map((item) => item.id));
    const merged = [...existingItems];

    for (const item of nextItems) {
        if (seen.has(item.id)) {
            continue;
        }
        seen.add(item.id);
        merged.push(item);
    }

    return merged;
};

const fetchImageKitLibrary = async (
    requestedLimit: number,
    options: { append?: boolean } = {},
) => {
    const skip = options.append ? libraryItems.value.length : 0;
    const result = await getImageList({
        limit: requestedLimit,
        skip,
        searchQuery: searchTerm.value.trim() || undefined,
        path: folderHint.value,
        sort: "DESC_CREATED",
    });
    const nextItems = result.files.map((item) => mapImageKitItem(item));
    const mergedItems = options.append
        ? mergeLibraryItems(libraryItems.value, nextItems)
        : nextItems;

    libraryItems.value = mergedItems;
    libraryTotal.value = result.total;
    libraryLimit.value = requestedLimit;
    libraryHasMore.value =
        nextItems.length >= requestedLimit &&
        mergedItems.length > skip;
};

const fetchLocalLibrary = async (
    requestedLimit: number,
    options: { append?: boolean } = {},
) => {
    const page = options.append
        ? Math.floor(libraryItems.value.length / requestedLimit) + 1
        : 1;
    const response = await requestFetch<LocalImageResponse>(
        "/api/content/local-images",
        {
            method: "GET",
            query: {
                limit: requestedLimit,
                page,
                search: searchTerm.value.trim() || undefined,
            },
        },
    );

    const data = response as LocalImageResponse;
    const nextItems = data.images.map<LibraryItem>((image) => ({
        id: image.filePath,
        name: image.name || image.filePath,
        filePath: image.filePath,
        url: image.url,
        source: "local",
        canDelete: true,
    }));
    const mergedItems = options.append
        ? mergeLibraryItems(libraryItems.value, nextItems)
        : nextItems;

    libraryItems.value = mergedItems;
    libraryTotal.value = data.total;
    libraryLimit.value = data.pageSize ?? requestedLimit;
    libraryHasMore.value =
        nextItems.length >= requestedLimit &&
        mergedItems.length < data.total;
};

const fetchLibrary = async (
    override: { append?: boolean; limit?: number } = {},
) => {
    const requestedLimit =
        override.limit ?? libraryLimit.value ?? DEFAULT_LIBRARY_LIMIT;
    isLibraryLoading.value = true;
    libraryError.value = null;

    try {
        if (libraryMode.value === "local") {
            await fetchLocalLibrary(requestedLimit, {
                append: override.append,
            });
        } else {
            await fetchImageKitLibrary(requestedLimit, {
                append: override.append,
            });
        }
    } catch (libraryFetchError) {
        libraryError.value =
            libraryFetchError instanceof Error
                ? libraryFetchError.message
                : "Failed to load images";
    } finally {
        isLibraryLoading.value = false;
    }
};

const handleFileChange = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
        return;
    }

    pending.value = true;
    error.value = null;

    try {
        const result = await uploadImage(file, {
            folder: folderHint.value,
            fileName: file.name,
        });
        const absoluteUrl = ensureAbsoluteUrl(result.url || result.filePath);
        localValue.value = absoluteUrl;
        commitValue();
        if (isLibraryOpen.value && libraryMode.value === "imagekit") {
            await fetchLibrary({ limit: libraryLimit.value });
            closeLibrary();
        }
    } catch (uploadError) {
        error.value =
            uploadError instanceof Error
                ? uploadError.message
                : "Upload failed";
    } finally {
        pending.value = false;
        input.value = "";
    }
};

const handleLocalFileChange = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
        return;
    }

    localUploadPending.value = true;
    localUploadError.value = null;

    try {
        const formData = new FormData();
        formData.append("file", file, file.name);

        const response = await requestFetch<{
            success: boolean;
            image?: { name: string; filePath: string; url: string };
        }>("/api/content/local-images", {
            method: "POST",
            body: formData,
        });

        const uploaded = response?.image;

        if (uploaded) {
            localValue.value = uploaded.url;
            commitValue();
            if (isLibraryOpen.value && isLocalLibrary.value) {
                await fetchLibrary({ limit: libraryLimit.value });
            }
            closeLibrary();
        }
    } catch (uploadError) {
        localUploadError.value =
            uploadError instanceof Error
                ? uploadError.message
                : "Failed to upload image";
    } finally {
        localUploadPending.value = false;
        input.value = "";
    }
};

const openLibrary = (mode: LibraryMode = "imagekit") => {
    libraryMode.value = mode;
    libraryItems.value = [];
    libraryTotal.value = 0;
    libraryHasMore.value = false;
    libraryError.value = null;
    localUploadError.value = null;
    libraryLimit.value = DEFAULT_LIBRARY_LIMIT;
    if (mode === "local") {
        searchTerm.value = "";
    }
    isLibraryOpen.value = true;
};

const closeLibrary = () => {
    isLibraryOpen.value = false;
    localDeletePending.value = null;
    localUploadError.value = null;
    closeLibraryPreview();
};

const searchLibrary = async () => {
    libraryLimit.value = DEFAULT_LIBRARY_LIMIT;
    libraryItems.value = [];
    libraryTotal.value = 0;
    libraryHasMore.value = false;
    await fetchLibrary({ limit: DEFAULT_LIBRARY_LIMIT });
};

const restoreLibraryScrollPosition = async (scrollTop: number | null) => {
    if (scrollTop === null) {
        return;
    }

    await nextTick();
    if (libraryBodyRef.value) {
        libraryBodyRef.value.scrollTop = scrollTop;
    }

    requestAnimationFrame(() => {
        if (libraryBodyRef.value) {
            libraryBodyRef.value.scrollTop = scrollTop;
        }
    });
};

const loadMoreImages = async () => {
    if (isLibraryLoading.value || !canLoadMore.value) {
        return;
    }

    const scrollTop = libraryBodyRef.value?.scrollTop ?? null;
    await fetchLibrary({
        append: true,
        limit: DEFAULT_LIBRARY_LIMIT,
    });
    await restoreLibraryScrollPosition(scrollTop);
};

watch(isLibraryOpen, (isOpen) => {
    if (!isOpen) {
        return;
    }
    void fetchLibrary({ limit: DEFAULT_LIBRARY_LIMIT });
});

const selectFromLibrary = (item: LibraryItem) => {
    if (!item?.url) {
        return;
    }
    localValue.value = ensureAbsoluteUrl(item.url);
    commitValue();
    closeLibrary();
};

const openLibraryPreview = (item: LibraryItem) => {
    if (!item?.url) {
        return;
    }
    previewLibraryItem.value = item;
};

const closeLibraryPreview = () => {
    previewLibraryItem.value = null;
};

const deleteLocalImage = async (item: LibraryItem) => {
    if (item.source !== "local" || !item.canDelete) {
        return;
    }

    if (typeof window !== "undefined") {
        const confirmed = window.confirm(
            `Delete ${item.name || item.filePath}? This cannot be undone.`,
        );
        if (!confirmed) {
            return;
        }
    }

    localDeletePending.value = item.id;
    localUploadError.value = null;

    try {
        await requestFetch("/api/content/local-images", {
            method: "DELETE",
            query: { path: item.filePath },
        });
        libraryItems.value = libraryItems.value.filter(
            (entry) => entry.id !== item.id,
        );
        if (previewLibraryItem.value?.id === item.id) {
            closeLibraryPreview();
        }
        libraryTotal.value = Math.max(0, libraryTotal.value - 1);
    } catch (deleteError) {
        localUploadError.value =
            deleteError instanceof Error
                ? deleteError.message
                : "Failed to delete image";
    } finally {
        localDeletePending.value = null;
    }
};

const setLibraryMode = (mode: LibraryMode) => {
    if (libraryMode.value === mode) {
        return;
    }
    libraryMode.value = mode;
    libraryItems.value = [];
    libraryTotal.value = 0;
    libraryHasMore.value = false;
    libraryError.value = null;
    localUploadError.value = null;
    libraryLimit.value = DEFAULT_LIBRARY_LIMIT;
    if (mode === "local") {
        searchTerm.value = "";
    }
    if (isLibraryOpen.value) {
        void fetchLibrary({ limit: DEFAULT_LIBRARY_LIMIT });
    }
};

onMounted(() => {
    if (props.modelValue) {
        const normalized = ensureAbsoluteUrl(props.modelValue);
        if (normalized !== props.modelValue) {
            localValue.value = normalized;
            emit("update:modelValue", normalized);
        }
    }
});

watch(isLibraryOpen, async (isOpen) => {
    if (!isOpen) {
        return;
    }
    await nextTick();
    const backdrop = document.querySelector<HTMLElement>(
        "[data-image-library]",
    );
    backdrop?.focus();
});
</script>

<style scoped>
.image-field {
    display: grid;
    gap: 0.75rem;
}

.sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
}

.image-field__preview {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    min-height: 10.5rem;
    border: 1px solid rgba(148, 163, 184, 0.3);
    border-radius: 0.75rem;
    overflow: hidden;
    max-width: 16rem;
    padding: 0;
    cursor: pointer;
    background: linear-gradient(135deg, rgba(241, 245, 249, 0.95), rgba(226, 232, 240, 0.85));
}

.image-field__preview-shell {
    position: relative;
    max-width: 16rem;
}

.image-field__preview img {
    display: block;
    width: 100%;
    height: auto;
}

.image-field__preview-picture {
    display: block;
    width: 100%;
}

.image-field__placeholder {
    display: grid;
    gap: 0.2rem;
    text-align: center;
    color: #334155;
    padding: 1rem;
}

.image-field__placeholder strong {
    font-size: 0.9rem;
}

.image-field__placeholder span {
    font-size: 0.75rem;
    color: #64748b;
}

.image-field__preview-tools,
.image-field__preview-clear {
    position: absolute;
    z-index: 2;
    border-radius: 9999px;
    border: 1px solid rgba(148, 163, 184, 0.45);
    background: rgba(255, 255, 255, 0.92);
    color: #0f172a;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: opacity 0.18s ease;
}

.image-field__preview-tools {
    left: 0.45rem;
    bottom: 0.45rem;
    width: 1.95rem;
    height: 1.95rem;
}

.image-field__preview-tools svg {
    width: 1rem;
    height: 1rem;
}

.image-field__preview-clear {
    top: 0.45rem;
    right: 0.45rem;
    width: 1.85rem;
    height: 1.85rem;
    font-size: 0.95rem;
    opacity: 0;
    pointer-events: none;
}

.image-field__preview-shell:hover .image-field__preview-clear,
.image-field__preview-shell:focus-within .image-field__preview-clear {
    opacity: 1;
    pointer-events: auto;
}

.image-field__preview:disabled,
.image-field__preview-tools:disabled,
.image-field__preview-clear:disabled {
    cursor: not-allowed;
    opacity: 0.75;
}

.image-field__controls {
    display: block;
}

.image-field__imagekit-panel {
    display: grid;
    gap: 0.625rem;
    padding: 0.75rem;
    border: 1px solid rgba(148, 163, 184, 0.35);
    border-radius: 0.75rem;
    background: rgba(248, 250, 252, 0.75);
}

.image-field__imagekit-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
}

.image-field__imagekit-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr));
    gap: 0.5rem;
}

.image-field__imagekit-field {
    display: grid;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: #475569;
}

.image-field__imagekit-field small {
    font-size: 0.65rem;
    color: #64748b;
}

.image-field__imagekit-field span,
.image-field__imagekit-url span {
    font-weight: 600;
}

.image-field__imagekit-field input,
.image-field__imagekit-field select,
.image-field__imagekit-url input {
    width: 100%;
    padding: 0.4rem 0.55rem;
    border-radius: 0.45rem;
    border: 1px solid rgba(148, 163, 184, 0.45);
    background: #fff;
    font-size: 0.8rem;
}

.image-field__imagekit-url {
    display: grid;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: #475569;
}

.image-field__input {
    width: 100%;
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    border: 1px solid rgba(148, 163, 184, 0.5);
    font-family: inherit;
}

.image-field__button {
    padding: 0.35rem 0.75rem;
    border-radius: 9999px;
    border: 1px solid rgba(148, 163, 184, 0.5);
    background: #fff;
    cursor: pointer;
    font-size: 0.875rem;
}

.image-field__button--primary {
    background: #0f172a;
    color: #fff;
    border-color: #0f172a;
}

.image-field__button--danger {
    background: #fee2e2;
    color: #b91c1c;
    border-color: #fecaca;
}

.image-field__button--danger:hover:not(:disabled) {
    background: #fecaca;
}

.image-field__button--danger:disabled {
    opacity: 0.7;
    cursor: not-allowed;
}

.image-field__error {
    color: #b91c1c;
    font-size: 0.875rem;
}

.image-field__hint {
    font-size: 0.875rem;
    color: #475569;
}

.image-field__library-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.45);
    display: grid;
    place-items: center;
    z-index: 10000;
    padding: 1.5rem;
}

.image-field__library {
    background: #fff;
    border-radius: 1rem;
    width: min(72rem, 100%);
    max-height: 90vh;
    display: grid;
    grid-template-rows: auto auto auto 1fr;
    overflow: hidden;
}

.image-field__library-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.5rem;
    border-bottom: 1px solid rgba(148, 163, 184, 0.3);
}

.image-field__library-header-left {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
}

.image-field__library-controls {
    display: flex;
    gap: 0.75rem;
    padding: 1rem 1.5rem;
    border-bottom: 1px solid rgba(148, 163, 184, 0.2);
    background: rgba(248, 250, 252, 0.65);
}

.image-field__library-tabs {
    display: inline-flex;
    gap: 0.5rem;
}

.image-field__tab {
    padding: 0.4rem 0.9rem;
    border-radius: 9999px;
    border: 1px solid rgba(148, 163, 184, 0.45);
    background: #ffffff;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
    color: #475569;
    transition:
        background-color 0.2s ease,
        color 0.2s ease,
        border-color 0.2s ease;
}

.image-field__tab--active {
    background: #0f172a;
    color: #ffffff;
    border-color: #0f172a;
}

.image-field__tab:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

.image-field__library-controls input {
    flex: 1;
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    border: 1px solid rgba(148, 163, 184, 0.5);
}

.image-field__library-controls button:not(.image-field__button) {
    padding: 0.5rem 0.9rem;
    border-radius: 9999px;
    border: 1px solid rgba(148, 163, 184, 0.5);
    background: #fff;
    cursor: pointer;
}

.image-field__library-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.75rem 1.5rem 0;
    font-size: 0.875rem;
    color: #334155;
}

.image-field__library-count {
    flex: 1;
}

.image-field__button--ghost {
    background: transparent;
    color: #0f172a;
    border-color: rgba(15, 23, 42, 0.35);
}

.image-field__library-body {
    padding: 1rem 1.5rem 1.5rem;
    overflow-y: auto;
}

.image-field__library-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 1rem;
    list-style: none;
    padding: 0;
    margin: 0;
}

.image-field__library-load-more {
    display: flex;
    justify-content: center;
    padding: 1.25rem 0 0.25rem;
}

.image-field__library-card {
    border: 1px solid rgba(148, 163, 184, 0.35);
    border-radius: 0.75rem;
    padding: 0.75rem;
    display: grid;
    gap: 0.75rem;
    background: #fff;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.image-field__library-thumbnail {
    border-radius: 0.5rem;
    overflow: hidden;
    background: rgba(148, 163, 184, 0.2);
    aspect-ratio: 4 / 3;
    display: grid;
    place-items: center;
}

.image-field__library-preview-trigger {
    width: 100%;
    height: 100%;
    display: block;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: zoom-in;
}

.image-field__library-preview-trigger:focus-visible {
    outline: 3px solid rgba(37, 99, 235, 0.55);
    outline-offset: -3px;
}

.image-field__library-preview-trigger img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    transition: transform 0.18s ease;
}

.image-field__library-preview-trigger:hover img {
    transform: scale(1.025);
}

.image-field__library-meta {
    display: grid;
    gap: 0.25rem;
}

.image-field__library-name {
    font-size: 0.95rem;
    color: #0f172a;
    word-break: break-word;
}

.image-field__library-path {
    font-size: 0.75rem;
    color: #64748b;
    word-break: break-all;
}

.image-field__library-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding: 0 1rem 0.5rem;
}

.image-field__error--inline {
    padding: 0 1.5rem;
}

.image-field__close {
    border: none;
    background: transparent;
    font-size: 1.125rem;
    cursor: pointer;
}

.image-field__preview-backdrop {
    position: fixed;
    inset: 0;
    z-index: 10020;
    display: grid;
    place-items: center;
    padding: 1.5rem;
    background: rgba(2, 6, 23, 0.72);
}

.image-field__preview-dialog {
    width: min(76rem, 100%);
    max-height: 92vh;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    overflow: hidden;
    border-radius: 1rem;
    background: #ffffff;
    box-shadow: 0 24px 70px rgba(2, 6, 23, 0.35);
}

.image-field__preview-dialog-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid rgba(148, 163, 184, 0.28);
}

.image-field__preview-dialog-copy {
    min-width: 0;
}

.image-field__preview-dialog-copy h3 {
    margin: 0;
    font-size: 1rem;
    color: #0f172a;
    word-break: break-word;
}

.image-field__preview-dialog-copy p {
    margin: 0.35rem 0 0;
    font-size: 0.78rem;
    color: #64748b;
    word-break: break-all;
}

.image-field__preview-dialog-body {
    min-height: 0;
    display: grid;
    place-items: center;
    padding: 1rem;
    background:
        linear-gradient(45deg, rgba(148, 163, 184, 0.18) 25%, transparent 25%),
        linear-gradient(-45deg, rgba(148, 163, 184, 0.18) 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, rgba(148, 163, 184, 0.18) 75%),
        linear-gradient(-45deg, transparent 75%, rgba(148, 163, 184, 0.18) 75%);
    background-color: #f8fafc;
    background-position:
        0 0,
        0 0.5rem,
        0.5rem -0.5rem,
        -0.5rem 0;
    background-size: 1rem 1rem;
}

.image-field__preview-dialog-body img {
    display: block;
    max-width: 100%;
    max-height: calc(92vh - 6.5rem);
    width: auto;
    height: auto;
    object-fit: contain;
    border-radius: 0.5rem;
    box-shadow: 0 12px 35px rgba(15, 23, 42, 0.18);
}
</style>
