<script lang="ts">
/** The og:video value edited by ContentVideoField: URL plus the size and MIME type the page head emits. */
export interface ContentVideoAsset {
    url: string;
    width: number | null;
    height: number | null;
    type: string | null;
}
</script>

<script setup lang="ts">
/**
 * Builder field for a page's og:video asset. It previews the clip and uploads to ImageKit or to the
 * site's local store (`/api/content/local-videos`, served from `/videos/…`). It can also pick an existing
 * local video or take a pasted URL. The pixel size is read from the loaded video, and the MIME type from the
 * uploaded file or the URL, so the page head can emit og:video:width/height/type without manual input.
 *
 * v-model: `ContentVideoAsset` (`url` empty when no video). Warnings are advisory: they flag choices that
 * link previews handle badly (non-MP4, large files, long clips, plain http) but never block the value.
 */
import { computed, ref, watch } from "vue";
import { useRequestFetch } from "#imports";
import { useImageKit } from "#imagekit/composables/useImageKit";

interface LocalVideo {
    name: string;
    url: string;
    type: string;
    size: number;
    updatedAt: string;
}

// props
const props = defineProps<{
    modelValue: ContentVideoAsset;
    /** ImageKit folder for uploads; defaults to the ImageKit layer's configured folder. */
    folder?: string;
}>();
const emit = defineEmits<{
    (event: "update:modelValue", value: ContentVideoAsset): void;
}>();

// composables
const requestFetch = useRequestFetch();
const { uploadImage: uploadToImageKit } = useImageKit();

// local data
const ACCEPT = "video/mp4,video/webm,video/quicktime,.mp4,.m4v,.webm,.mov";
const SOFT_SIZE_LIMIT = 5 * 1024 * 1024;
const LONG_CLIP_SECONDS = 30;
const VIDEO_TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime" };

const urlDraft = ref(props.modelValue.url ?? "");
const pending = ref<"imagekit" | "local" | null>(null);
const error = ref<string | null>(null);
const lastFileSize = ref<number | null>(null);
const duration = ref<number | null>(null);
const imageKitInput = ref<HTMLInputElement | null>(null);
const localInput = ref<HTMLInputElement | null>(null);
const isPickerOpen = ref(false);
const pickerLoading = ref(false);
const localVideos = ref<LocalVideo[]>([]);

// computed
const hasVideo = computed(() => Boolean(props.modelValue.url));
const isRootRelative = computed(() => /^\/(?!\/)/.test(props.modelValue.url));

const summary = computed(() => {
    const parts: string[] = [];
    const { width, height, type } = props.modelValue;
    if (width && height) parts.push(`${width}×${height}`);
    if (duration.value) parts.push(`${duration.value.toFixed(1)}s`);
    if (type) parts.push(type);
    if (lastFileSize.value) parts.push(formatSize(lastFileSize.value));
    return parts.join(" · ");
});

const warnings = computed(() => {
    const list: string[] = [];
    const { url, type } = props.modelValue;
    if (!url) return list;
    if (type && type !== "video/mp4") {
        list.push("MP4 (H.264) is the format link previews play most reliably.");
    }
    if (/^http:\/\//i.test(url)) {
        list.push("Plain http: most platforms require an https og:video URL.");
    }
    if (lastFileSize.value && lastFileSize.value > SOFT_SIZE_LIMIT) {
        list.push(`Large for a share clip (${formatSize(lastFileSize.value)}); aim for a few MB at most.`);
    }
    if (duration.value && duration.value > LONG_CLIP_SECONDS) {
        list.push(`Long for a preview (${Math.round(duration.value)}s); short loops work best.`);
    }
    return list;
});

// watchers
watch(
    () => props.modelValue.url,
    (url) => {
        urlDraft.value = url ?? "";
        duration.value = null;
    },
);

// local page API
/** Human file size, e.g. `95 KB`, `4.2 MB`. */
function formatSize(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** MIME type from a URL's extension, or null. */
const typeFromUrl = (url: string): string | null => {
    const extension = url.split(/[?#]/)[0]?.split(".").pop()?.toLowerCase() ?? "";
    return VIDEO_TYPES[extension] ?? null;
};

/** Emits a new asset. Size is unknown until the preview loads it, so a new URL clears width/height. */
const setAsset = (url: string, type: string | null, size: number | null = null) => {
    lastFileSize.value = size;
    emit("update:modelValue", { url, width: null, height: null, type: url ? type ?? typeFromUrl(url) : null });
};

/** Commits the typed URL when it changed. */
const commitUrl = () => {
    const next = urlDraft.value.trim();
    if (next === props.modelValue.url) return;
    error.value = null;
    setAsset(next, null);
};

/** Reads the clip's pixel size (and length) once the preview has loaded its metadata. */
const onMetadata = (event: Event) => {
    const video = event.target as HTMLVideoElement;
    duration.value = Number.isFinite(video.duration) ? video.duration : null;
    const width = video.videoWidth || null;
    const height = video.videoHeight || null;
    if (width !== props.modelValue.width || height !== props.modelValue.height) {
        emit("update:modelValue", { ...props.modelValue, width, height });
    }
};

const onPreviewError = () => {
    if (props.modelValue.url) {
        error.value = "The browser could not load this video. Check the URL and the format.";
    }
};

/** Client-side checks shared by both upload targets. */
const checkFile = (file: File): string | null => {
    const type = file.type || typeFromUrl(file.name);
    if (!type || !type.startsWith("video/")) return "Choose a video file (.mp4, .m4v, .webm or .mov).";
    return null;
};

const uploadImageKit = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    error.value = checkFile(file);
    if (error.value) return;
    pending.value = "imagekit";
    try {
        const result = await uploadToImageKit(file, { folder: props.folder, fileName: file.name });
        if (!result.url) throw new Error("ImageKit returned no URL");
        setAsset(result.url, file.type || null, file.size);
    } catch (uploadError) {
        error.value = uploadError instanceof Error ? uploadError.message : "ImageKit upload failed";
    } finally {
        pending.value = null;
    }
};

const uploadLocal = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    error.value = checkFile(file);
    if (error.value) return;
    pending.value = "local";
    try {
        const form = new FormData();
        form.append("file", file, file.name);
        const response = await requestFetch<{ success: boolean; video?: LocalVideo }>("/api/content/local-videos", {
            method: "POST",
            body: form,
        });
        if (!response?.video) throw new Error("Upload returned no video");
        setAsset(response.video.url, response.video.type, response.video.size);
    } catch (uploadError) {
        const data = (uploadError as { data?: { statusMessage?: string } })?.data;
        error.value = data?.statusMessage ?? (uploadError instanceof Error ? uploadError.message : "Upload failed");
    } finally {
        pending.value = null;
    }
};

const togglePicker = async () => {
    isPickerOpen.value = !isPickerOpen.value;
    if (!isPickerOpen.value) return;
    pickerLoading.value = true;
    try {
        const response = await requestFetch<{ videos: LocalVideo[] }>("/api/content/local-videos");
        localVideos.value = response?.videos ?? [];
    } catch {
        error.value = "Could not list local videos";
    } finally {
        pickerLoading.value = false;
    }
};

const pickLocal = (video: LocalVideo) => {
    isPickerOpen.value = false;
    error.value = null;
    setAsset(video.url, video.type, video.size);
};

const clear = () => {
    error.value = null;
    setAsset("", null);
};
</script>

<template>
    <div class="video-field">
        <div class="video-field__preview">
            <video
                v-if="hasVideo"
                :key="modelValue.url"
                :src="modelValue.url"
                muted
                loop
                autoplay
                playsinline
                preload="metadata"
                @loadedmetadata="onMetadata"
                @error="onPreviewError"
            />
            <div v-else class="video-field__placeholder">
                <strong>No video</strong>
                <span>Optional. Link previews that play og:video show it; others use the image.</span>
            </div>
        </div>

        <p v-if="hasVideo && summary" class="video-field__meta">{{ summary }}</p>
        <p v-if="hasVideo && isRootRelative" class="video-field__hint">
            Served from this site; the page head resolves it to the site URL.
        </p>

        <div class="video-field__actions">
            <button type="button" class="video-field__button video-field__button--primary" :disabled="pending !== null" @click="imageKitInput?.click()">
                {{ pending === "imagekit" ? "Uploading…" : "Upload to ImageKit" }}
            </button>
            <button type="button" class="video-field__button" :disabled="pending !== null" @click="localInput?.click()">
                {{ pending === "local" ? "Uploading…" : "Upload local" }}
            </button>
            <button type="button" class="video-field__button" :disabled="pending !== null" :aria-expanded="isPickerOpen ? 'true' : 'false'" @click="togglePicker">
                Choose local…
            </button>
            <button v-if="hasVideo" type="button" class="video-field__button video-field__button--danger" :disabled="pending !== null" @click="clear">
                Remove
            </button>
        </div>

        <div v-if="isPickerOpen" class="video-field__picker">
            <p v-if="pickerLoading" class="video-field__hint">Loading…</p>
            <p v-else-if="!localVideos.length" class="video-field__hint">No local videos yet.</p>
            <button
                v-for="video in localVideos"
                v-else
                :key="video.url"
                type="button"
                class="video-field__pick"
                @click="pickLocal(video)"
            >
                <span>{{ video.name }}</span>
                <small>{{ formatSize(video.size) }}</small>
            </button>
        </div>

        <input
            v-model="urlDraft"
            type="text"
            class="video-field__input"
            placeholder="https://…/social-preview.mp4 or /videos/clip.mp4"
            :disabled="pending !== null"
            @change="commitUrl"
            @blur="commitUrl"
        />

        <p v-if="error" class="video-field__error" role="alert">{{ error }}</p>
        <ul v-if="warnings.length" class="video-field__warnings">
            <li v-for="warning in warnings" :key="warning">{{ warning }}</li>
        </ul>

        <input ref="imageKitInput" type="file" :accept="ACCEPT" class="video-field__file" @change="uploadImageKit" />
        <input ref="localInput" type="file" :accept="ACCEPT" class="video-field__file" @change="uploadLocal" />
    </div>
</template>

<style scoped>
.video-field {
    display: grid;
    gap: 0.6rem;
}

.video-field__preview {
    display: grid;
    place-items: center;
    max-width: 16rem;
    aspect-ratio: 1.91 / 1;
    border: 1px solid rgba(148, 163, 184, 0.3);
    border-radius: 0.75rem;
    overflow: hidden;
    background: linear-gradient(135deg, rgba(241, 245, 249, 0.95), rgba(226, 232, 240, 0.85));
}

.video-field__preview video {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    background: #0f172a;
}

.video-field__placeholder {
    display: grid;
    gap: 0.2rem;
    padding: 1rem;
    text-align: center;
    color: #334155;
}

.video-field__placeholder strong {
    font-size: 0.9rem;
}

.video-field__placeholder span,
.video-field__meta,
.video-field__hint {
    font-size: 0.75rem;
    color: #64748b;
}

.video-field__meta {
    font-variant-numeric: tabular-nums;
}

.video-field__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
}

.video-field__button {
    padding: 0.35rem 0.75rem;
    border-radius: 9999px;
    border: 1px solid rgba(148, 163, 184, 0.5);
    background: #fff;
    cursor: pointer;
    font-size: 0.875rem;
}

.video-field__button:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

.video-field__button--primary {
    background: #0f172a;
    color: #fff;
    border-color: #0f172a;
}

.video-field__button--danger {
    background: #fee2e2;
    color: #b91c1c;
    border-color: #fecaca;
}

.video-field__picker {
    display: grid;
    gap: 0.25rem;
    max-height: 12rem;
    overflow-y: auto;
    padding: 0.5rem;
    border: 1px solid rgba(148, 163, 184, 0.35);
    border-radius: 0.75rem;
    background: rgba(248, 250, 252, 0.75);
}

.video-field__pick {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.35rem 0.5rem;
    border: 0;
    border-radius: 0.45rem;
    background: transparent;
    text-align: left;
    font-size: 0.8rem;
    cursor: pointer;
}

.video-field__pick:hover,
.video-field__pick:focus-visible {
    background: rgba(148, 163, 184, 0.18);
}

.video-field__pick small {
    color: #64748b;
}

.video-field__input {
    width: 100%;
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    border: 1px solid rgba(148, 163, 184, 0.5);
    font-family: inherit;
}

.video-field__error {
    color: #b91c1c;
    font-size: 0.875rem;
}

.video-field__warnings {
    margin: 0;
    padding-left: 1.1rem;
    font-size: 0.8rem;
    color: #92400e;
}

.video-field__file {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
}
</style>
