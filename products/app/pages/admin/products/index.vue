<script setup lang="ts">
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import { useProductsStore } from "../../../stores/products";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
const store = useProductsStore();
onMounted(() => store.loadCatalog());
</script>

<template>
  <ProductAdminFrame eyebrow="Catalog control" title="Products" description="One catalog, two commerce modes. Simple products keep one managed SKU; variant products expose their SKU matrix.">
    <template #actions><NuxtLink to="/admin/products/new">New product</NuxtLink></template>
    <div class="catalog-table pa-card">
      <div class="catalog-table__head"><span>Product</span><span>Mode</span><span>Status</span><span>Updated</span></div>
      <NuxtLink v-for="product in store.page.items" :key="product._id" :to="`/admin/products/${product._id.slice('product:'.length)}`" class="catalog-row">
        <span><strong>{{ product.name }}</strong><small>/{{ product.slug }}</small></span><code>{{ product.commerceMode }}</code><em>{{ product.status }}</em><time>{{ new Date(product.updatedAt).toLocaleDateString() }}</time>
      </NuxtLink>
      <p v-if="!store.loading && !store.page.items.length" class="catalog-empty pa-empty">The catalog is clear. Create the first product.</p>
    </div>
  </ProductAdminFrame>
</template>

<style scoped>
.catalog-table { overflow: hidden; padding: 0; }
.catalog-table__head, .catalog-row { display: grid; grid-template-columns: minmax(0, 1fr) 8rem 7rem 9rem; gap: 1rem; align-items: center; padding: 0.9rem 1rem; }
.catalog-table__head { background: var(--pa-surface-muted); color: var(--pa-text-muted); font-size: 0.72rem; font-weight: 700; }
.catalog-row { border-top: 1px solid var(--pa-border); color: var(--pa-text); text-decoration: none; transition: background 150ms ease; }
.catalog-row:hover { background: var(--pa-accent-soft); }
.catalog-row > span { display: grid; gap: 0.15rem; }
.catalog-row strong { font-size: 0.95rem; font-weight: 700; }
.catalog-row small, .catalog-row time { color: var(--pa-text-muted); font-size: 0.78rem; }
.catalog-row code { color: var(--pa-accent-hover); font-size: 0.72rem; }
.catalog-row em { font-size: 0.75rem; font-style: normal; }
.catalog-empty { min-height: 12rem; margin: 0; border: 0; border-radius: 0; }
@media(max-width:700px) { .catalog-table__head { display: none; } .catalog-row { grid-template-columns: minmax(0, 1fr) auto; } .catalog-row time { display: none; } }
</style>
