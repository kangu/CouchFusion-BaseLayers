<script setup lang="ts">
// The product screen, laid out like WooCommerce's: name, description, Product data, short
// description and custom fields on the left; Publish, categories, tags and images on the right.
import { ref, watch } from "vue";
import { STATUS_LABELS, type Product, type ProductCategory, type ProductErrors } from "#products/utils/product";
import { formatProductDate } from "../../utils/products-admin";
import ProductsDataBox from "./ProductsDataBox.vue";
import ProductsImageInput from "./ProductsImageInput.vue";
import ProductsRichText from "./ProductsRichText.vue";
import ProductsTagsInput from "./ProductsTagsInput.vue";

const product = defineModel<Product>({ required: true });
defineProps<{
  categories: Array<ProductCategory & { depth: number }>;
  errors: ProductErrors;
  saving: boolean;
  isNew: boolean;
}>();
const emit = defineEmits<{
  (event: "save", status: "published" | "draft"): void;
  (event: "trash"): void;
}>();

const toggleCategory = (id: string, checked: boolean) => {
  product.value.categoryIds = checked
    ? [...product.value.categoryIds, id]
    : product.value.categoryIds.filter((item) => item !== id);
};

// "Add product gallery images": each image set here is appended to the gallery.
const galleryDraft = ref("");
watch(galleryDraft, (url) => {
  if (!url) return;
  if (!product.value.gallery.includes(url)) product.value.gallery = [...product.value.gallery, url];
  galleryDraft.value = "";
});
const moveGallery = (index: number, step: number) => {
  const gallery = [...product.value.gallery];
  const target = index + step;
  if (target < 0 || target >= gallery.length) return;
  [gallery[index], gallery[target]] = [gallery[target]!, gallery[index]!];
  product.value.gallery = gallery;
};

const addCustomField = () => {
  product.value.customFields = [...product.value.customFields, { key: "", value: "" }];
};
</script>

<template>
  <form class="pe" @submit.prevent="emit('save', product.status === 'published' ? 'published' : 'draft')">
    <div class="pe__main">
      <div class="pa-field">
        <label class="pa-sr" for="pe-name">Product name</label>
        <input id="pe-name" v-model="product.name" class="pe__name" :class="{ 'pa-invalid': errors.name }" type="text" placeholder="Product name" autocomplete="off" />
        <span v-if="errors.name" class="pa-error">{{ errors.name }}</span>
        <label class="pe__slug">
          <span class="pa-muted">Slug:</span>
          <input v-model="product.slug" type="text" placeholder="made from the name" />
        </label>
      </div>

      <ProductsRichText v-model="product.description" label="Description" min-height="14rem" />

      <ProductsDataBox v-model="product" :errors="errors" />

      <section class="pa-box">
        <header class="pa-box__head"><h2 class="pa-box__title">Product short description</h2></header>
        <div class="pa-box__body">
          <ProductsRichText v-model="product.shortDescription" label="Short description" min-height="6rem" />
          <p class="pa-hint">A summary shown next to the product image, above the price.</p>
        </div>
      </section>

      <section class="pa-box">
        <header class="pa-box__head"><h2 class="pa-box__title">Custom fields</h2></header>
        <div class="pa-box__body">
          <p v-if="!product.customFields.length" class="pa-hint">Extra information as name / value pairs, as in WordPress (for example “material” → “linen”).</p>
          <div v-for="(field, index) in product.customFields" :key="index" class="pe__custom">
            <input v-model="field.key" type="text" placeholder="Name" aria-label="Custom field name" />
            <textarea v-model="field.value" rows="1" placeholder="Value" aria-label="Custom field value" />
            <button type="button" class="pa-link pa-link--danger" @click="product.customFields = product.customFields.filter((_, i) => i !== index)">Delete</button>
          </div>
          <div><button type="button" class="pa-btn" @click="addCustomField">Add custom field</button></div>
        </div>
      </section>
    </div>

    <aside class="pe__side">
      <section class="pa-box">
        <header class="pa-box__head"><h2 class="pa-box__title">Publish</h2></header>
        <div class="pa-box__body">
          <dl class="pe__facts">
            <div><dt>Status:</dt><dd><strong>{{ isNew ? "Not saved yet" : STATUS_LABELS[product.status] }}</strong></dd></div>
            <div v-if="product.publishedAt"><dt>Published on:</dt><dd>{{ formatProductDate(product.publishedAt) }}</dd></div>
            <div v-if="!isNew"><dt>Last saved:</dt><dd>{{ formatProductDate(product.updatedAt) }}</dd></div>
          </dl>
          <label class="pa-check"><input v-model="product.featured" type="checkbox" /> Featured product</label>
          <div class="pe__publish">
            <button v-if="!isNew" type="button" class="pa-link pa-link--danger" :disabled="saving" @click="emit('trash')">Move to Trash</button>
            <span v-else />
            <div class="pe__publish-buttons">
              <template v-if="product.status === 'published' && !isNew">
                <button type="button" class="pa-link" :disabled="saving" @click="emit('save', 'draft')">Switch to draft</button>
                <button type="button" class="pa-btn pa-btn--primary" :disabled="saving" @click="emit('save', 'published')">{{ saving ? "Saving…" : "Update" }}</button>
              </template>
              <template v-else>
                <button type="button" class="pa-btn" :disabled="saving" @click="emit('save', 'draft')">Save draft</button>
                <button type="button" class="pa-btn pa-btn--primary" :disabled="saving" @click="emit('save', 'published')">{{ saving ? "Saving…" : "Publish" }}</button>
              </template>
            </div>
          </div>
        </div>
      </section>

      <section class="pa-box">
        <header class="pa-box__head"><h2 class="pa-box__title">Product categories</h2></header>
        <div class="pa-box__body">
          <ul v-if="categories.length" class="pe__categories">
            <li v-for="category in categories" :key="category.id" :style="{ paddingLeft: `${category.depth * 1.1}rem` }">
              <label class="pa-check">
                <input type="checkbox" :checked="product.categoryIds.includes(category.id)" @change="toggleCategory(category.id, ($event.target as HTMLInputElement).checked)" />
                {{ category.name }}
              </label>
            </li>
          </ul>
          <p v-else class="pa-hint">No categories yet.</p>
          <NuxtLink to="/admin/products/categories" class="pa-link">+ Manage categories</NuxtLink>
        </div>
      </section>

      <section class="pa-box">
        <header class="pa-box__head"><h2 class="pa-box__title">Product tags</h2></header>
        <div class="pa-box__body"><ProductsTagsInput v-model="product.tags" /></div>
      </section>

      <section class="pa-box">
        <header class="pa-box__head"><h2 class="pa-box__title">Product image</h2></header>
        <div class="pa-box__body"><ProductsImageInput v-model="product.image" set-label="Set product image" /></div>
      </section>

      <section class="pa-box">
        <header class="pa-box__head"><h2 class="pa-box__title">Product gallery</h2></header>
        <div class="pa-box__body">
          <ul v-if="product.gallery.length" class="pe__gallery">
            <li v-for="(url, index) in product.gallery" :key="url">
              <img :src="url" alt="" loading="lazy" />
              <div class="pe__gallery-tools">
                <button type="button" :disabled="index === 0" aria-label="Move earlier" @click="moveGallery(index, -1)">‹</button>
                <button type="button" aria-label="Remove image" @click="product.gallery = product.gallery.filter((item) => item !== url)">×</button>
                <button type="button" :disabled="index === product.gallery.length - 1" aria-label="Move later" @click="moveGallery(index, 1)">›</button>
              </div>
            </li>
          </ul>
          <ProductsImageInput v-model="galleryDraft" set-label="Add product gallery images" />
        </div>
      </section>

      <slot name="side" />
    </aside>
  </form>
</template>

<style scoped>
.pe { display: grid; grid-template-columns: minmax(0, 1fr) 18.5rem; gap: 1.25rem; align-items: start; }
.pe__main, .pe__side { display: grid; gap: 1.25rem; min-width: 0; }
.pe__name { padding: 0.6rem 0.75rem; font-size: 1.35rem; font-weight: 600; }
.pe__slug { display: flex; gap: 0.5rem; align-items: center; font-size: 0.8125rem; }
.pe__slug input { max-width: 24rem; padding: 0.25rem 0.5rem; font-size: 0.8125rem; }
.pe__custom { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto; gap: 0.5rem; align-items: start; }
.pe__custom textarea { min-height: 2.3rem; }
.pe__facts { display: grid; gap: 0.3rem; margin: 0; font-size: 0.8125rem; }
.pe__facts div { display: flex; gap: 0.35rem; }
.pe__facts dt { color: var(--pa-muted); }
.pe__facts dd { margin: 0; }
.pe__publish { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; justify-content: space-between; padding-top: 0.75rem; border-top: 1px solid var(--pa-line); }
.pe__publish-buttons { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin-left: auto; }
.pe__categories { display: grid; gap: 0.4rem; max-height: 16rem; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
.pe__gallery { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.5rem; margin: 0; padding: 0; list-style: none; }
.pe__gallery li { position: relative; border: 1px solid var(--pa-line); border-radius: 6px; overflow: hidden; background: var(--pa-sunken); }
.pe__gallery img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; }
.pe__gallery-tools { display: flex; justify-content: space-between; }
.pe__gallery-tools button { flex: 1; padding: 0.1rem; border: 0; background: var(--pa-surface); color: inherit; cursor: pointer; }
.pe__gallery-tools button:disabled { opacity: 0.35; cursor: default; }
@media (max-width: 1000px) { .pe { grid-template-columns: minmax(0, 1fr); } }
</style>
