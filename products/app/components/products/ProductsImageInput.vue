<script setup lang="ts">
// One image: upload it (imagekit layer) or paste a URL. Used for the product image,
// variation images and category thumbnails.
import { ref } from "vue";
import { uploadProductImage } from "../../utils/products-admin";

const model = defineModel<string>({ default: "" });
const props = withDefaults(defineProps<{ setLabel?: string; compact?: boolean }>(), {
  setLabel: "Set image",
  compact: false,
});

const folder = useRuntimeConfig().public.products?.imageFolder ?? "products";
const busy = ref(false);
const error = ref("");
const showUrl = ref(false);
const urlDraft = ref("");
const fileInput = ref<HTMLInputElement | null>(null);

const upload = async (event: Event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  busy.value = true;
  error.value = "";
  try {
    model.value = await uploadProductImage(file, folder);
  } catch (cause) {
    error.value = (cause as Error).message;
    showUrl.value = true;
  } finally {
    busy.value = false;
    if (fileInput.value) fileInput.value.value = "";
  }
};

const useUrl = () => {
  if (urlDraft.value.trim()) model.value = urlDraft.value.trim();
  urlDraft.value = "";
  showUrl.value = false;
};
</script>

<template>
  <div class="pii" :class="{ 'pii--compact': props.compact }">
    <button v-if="model" type="button" class="pii__preview" title="Replace image" :disabled="busy" @click="fileInput?.click()">
      <img :src="model" alt="" loading="lazy" />
    </button>
    <div class="pii__actions">
      <button type="button" class="pa-link" :disabled="busy" @click="fileInput?.click()">
        {{ busy ? "Uploading…" : model ? "Replace image" : setLabel }}
      </button>
      <button type="button" class="pa-link" @click="showUrl = !showUrl">Use URL</button>
      <button v-if="model" type="button" class="pa-link pa-link--danger" @click="model = ''">Remove</button>
    </div>
    <div v-if="showUrl" class="pii__url">
      <input v-model="urlDraft" type="url" placeholder="https://…" @keydown.enter.prevent="useUrl" />
      <button type="button" class="pa-btn" @click="useUrl">Use</button>
    </div>
    <p v-if="error" class="pa-error">{{ error }}</p>
    <input ref="fileInput" type="file" accept="image/*" hidden @change="upload" />
  </div>
</template>

<style scoped>
.pii { display: grid; gap: 0.5rem; }
.pii__preview { padding: 0; border: 1px solid var(--pa-line); border-radius: var(--pa-radius-sm); background: var(--pa-sunken); overflow: hidden; cursor: pointer; }
.pii__preview img { display: block; width: 100%; max-height: 16rem; object-fit: contain; }
.pii--compact .pii__preview img { max-height: 6rem; }
.pii__actions { display: flex; flex-wrap: wrap; gap: 0.4rem 0.9rem; }
.pii__url { display: flex; gap: 0.4rem; }
</style>
