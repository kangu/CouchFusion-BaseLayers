<script setup lang="ts">
// Products → Categories: the WordPress layout, a form on the left (add or edit) and the
// list on the right.
import { computed, ref } from "vue";
import { categoryWithDescendants, type ProductCategory, type ProductErrors } from "#products/utils/product";
import ProductsAdminPage from "../../../components/products/ProductsAdminPage.vue";
import ProductsImageInput from "../../../components/products/ProductsImageInput.vue";
import { readProductsApiError, freshProductsData } from "../../../utils/products-admin";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
useHead({ title: "Product categories" });

type ListedCategory = ProductCategory & { depth: number; count: number };

const { data, pending, error, refresh } = await useFetch<{ categories: ListedCategory[] }>(
  "/api/admin/products/categories",
  { getCachedData: freshProductsData, key: "products-admin-categories" },
);
const categories = computed(() => data.value?.categories ?? []);

const blank = () => ({ name: "", slug: "", parentId: "", description: "", image: "" });
const form = ref(blank());
const editingId = ref<string | null>(null);
const errors = ref<ProductErrors>({});
const saving = ref(false);
const notice = ref<{ type: "success" | "error"; message: string } | null>(null);

// A category cannot move under itself or one of its subcategories.
const parentChoices = computed(() => {
  if (!editingId.value) return categories.value;
  const blocked = categoryWithDescendants(categories.value, editingId.value);
  return categories.value.filter((category) => !blocked.has(category.id));
});

const edit = (category: ListedCategory) => {
  editingId.value = category.id;
  form.value = {
    name: category.name,
    slug: category.slug,
    parentId: category.parentId ?? "",
    description: category.description,
    image: category.image,
  };
  errors.value = {};
  notice.value = null;
};

const cancel = () => {
  editingId.value = null;
  form.value = blank();
  errors.value = {};
};

const save = async () => {
  saving.value = true;
  notice.value = null;
  try {
    const url = editingId.value ? `/api/admin/products/categories/${editingId.value}` : "/api/admin/products/categories";
    await $fetch(url, { method: editingId.value ? "PUT" : "POST", body: form.value });
    notice.value = { type: "success", message: editingId.value ? "Category updated." : "Category added." };
    cancel();
    await refresh();
  } catch (cause) {
    const problem = readProductsApiError(cause);
    errors.value = problem.errors;
    notice.value = { type: "error", message: problem.message };
  } finally {
    saving.value = false;
  }
};

const remove = async (category: ListedCategory) => {
  const products = category.count ? ` Its ${category.count} product${category.count === 1 ? "" : "s"} will stay, without this category.` : "";
  if (!window.confirm(`Delete the category “${category.name}”?${products}`)) return;
  notice.value = null;
  try {
    await $fetch(`/api/admin/products/categories/${category.id}`, { method: "DELETE" });
    if (editingId.value === category.id) cancel();
    notice.value = { type: "success", message: "Category deleted." };
    await refresh();
  } catch (cause) {
    notice.value = { type: "error", message: readProductsApiError(cause).message };
  }
};
</script>

<template>
  <ProductsAdminPage title="Product categories" :notice="notice" @dismiss="notice = null">
    <p class="pa-hint pc__intro">
      Product categories group your products in the shop. A category can have subcategories (a parent).
    </p>
    <div class="pc">
      <form class="pa-box pc__form" @submit.prevent="save">
        <header class="pa-box__head">
          <h2 class="pa-box__title">{{ editingId ? "Edit category" : "Add new category" }}</h2>
        </header>
        <div class="pa-box__body">
          <label class="pa-field">
            <span>Name</span>
            <input v-model="form.name" type="text" :class="{ 'pa-invalid': errors.name }" />
            <span v-if="errors.name" class="pa-error">{{ errors.name }}</span>
            <span v-else class="pa-hint">The name as it appears in the shop.</span>
          </label>
          <label class="pa-field">
            <span>Slug</span>
            <input v-model="form.slug" type="text" />
            <span class="pa-hint">The URL-friendly version of the name: lowercase letters, numbers and hyphens. Made from the name when empty.</span>
          </label>
          <label class="pa-field">
            <span>Parent category</span>
            <select v-model="form.parentId" :class="{ 'pa-invalid': errors.parentId }">
              <option value="">None</option>
              <option v-for="category in parentChoices" :key="category.id" :value="category.id">
                {{ "— ".repeat(category.depth) }}{{ category.name }}
              </option>
            </select>
            <span v-if="errors.parentId" class="pa-error">{{ errors.parentId }}</span>
          </label>
          <label class="pa-field">
            <span>Description</span>
            <textarea v-model="form.description" rows="4" />
          </label>
          <div class="pa-field">
            <span>Thumbnail</span>
            <ProductsImageInput v-model="form.image" compact set-label="Upload/Add image" />
          </div>
          <div class="pc__buttons">
            <button type="submit" class="pa-btn pa-btn--primary" :disabled="saving">
              {{ saving ? "Saving…" : editingId ? "Update" : "Add new category" }}
            </button>
            <button v-if="editingId" type="button" class="pa-link" @click="cancel">Cancel</button>
          </div>
        </div>
      </form>

      <div class="pa-table-wrap">
        <p v-if="error" class="pa-notice pa-notice--error">Could not load the categories: {{ error.message }}</p>
        <table v-else class="pa-table">
          <thead>
            <tr>
              <th scope="col"><span class="pa-sr">Image</span></th>
              <th scope="col">Name</th>
              <th scope="col">Description</th>
              <th scope="col">Slug</th>
              <th scope="col">Count</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="category in categories" :key="category.id" :class="{ 'pc__editing': editingId === category.id }">
              <td><span class="pa-thumb" :style="category.image ? { backgroundImage: `url(&quot;${category.image}&quot;)` } : undefined" /></td>
              <td class="pc__name">
                <strong>{{ "— ".repeat(category.depth) }}{{ category.name }}</strong>
                <div class="pc__row-actions">
                  <button type="button" class="pa-link" @click="edit(category)">Edit</button>
                  <button type="button" class="pa-link pa-link--danger" @click="remove(category)">Delete</button>
                </div>
              </td>
              <td class="pc__description">{{ category.description || "—" }}</td>
              <td><code>{{ category.slug }}</code></td>
              <td>
                <NuxtLink :to="{ path: '/admin/products', query: { category: category.id } }" class="pa-link">{{ category.count }}</NuxtLink>
              </td>
            </tr>
            <tr v-if="!pending && !categories.length">
              <td colspan="5" class="pa-empty">No categories yet. Add the first one with the form.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </ProductsAdminPage>
</template>

<style scoped>
.pc__intro { margin-top: -0.5rem; }
.pc { display: grid; grid-template-columns: 20rem minmax(0, 1fr); gap: 1.25rem; align-items: start; }
.pc__buttons { display: flex; gap: 0.75rem; align-items: center; }
.pc__name { min-width: 10rem; }
.pc__row-actions { display: flex; gap: 0.75rem; margin-top: 0.3rem; font-size: 0.78rem; }
.pc__description { max-width: 18rem; color: var(--pa-muted); }
.pc__editing { background: var(--pa-accent-soft); }
.pa-table code { font-family: var(--aw-font-mono, ui-monospace, monospace); font-size: 0.78rem; }
@media (max-width: 900px) { .pc { grid-template-columns: minmax(0, 1fr); } }
</style>
