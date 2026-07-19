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
    <div class="catalog-table">
      <div class="catalog-table__head"><span>Product</span><span>Mode</span><span>Status</span><span>Updated</span></div>
      <NuxtLink v-for="product in store.page.items" :key="product._id" :to="`/admin/products/${product._id.slice('product:'.length)}`" class="catalog-row">
        <span><strong>{{ product.name }}</strong><small>/{{ product.slug }}</small></span><code>{{ product.commerceMode }}</code><em>{{ product.status }}</em><time>{{ new Date(product.updatedAt).toLocaleDateString() }}</time>
      </NuxtLink>
      <p v-if="!store.loading && !store.page.items.length" class="catalog-empty">The catalog is clear. Create the first product.</p>
    </div>
  </ProductAdminFrame>
</template>

<style scoped>
.catalog-table{border-top:1px solid #d5ccbf}.catalog-table__head,.catalog-row{display:grid;grid-template-columns:minmax(0,1fr) 8rem 7rem 8rem;gap:1rem;align-items:center;padding:.9rem 1rem}.catalog-table__head{color:#887d70;font-size:.62rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase}.catalog-row{border-top:1px solid #e4ddd3;color:#28231e;text-decoration:none;transition:background .18s ease}.catalog-row:hover{background:#f6efe5}.catalog-row>span{display:grid}.catalog-row strong{font:600 1rem/1.2 Georgia,serif}.catalog-row small{color:#8a7e70}.catalog-row code{color:#d9480f;font-size:.7rem;text-transform:uppercase}.catalog-row em{font-size:.72rem;font-style:normal;text-transform:uppercase}.catalog-row time{color:#776c60;font-size:.76rem}.catalog-empty{border:1px dashed #cbbfaf;padding:3rem;text-align:center;color:#817568}@media(max-width:700px){.catalog-table__head{display:none}.catalog-row{grid-template-columns:1fr 5rem}.catalog-row time{display:none}}
</style>
