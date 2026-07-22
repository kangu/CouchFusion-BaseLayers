<script setup lang="ts">
import type { ProductCategoryDocument } from "../../../types/products";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import { useProductsStore } from "../../../stores/products";
definePageMeta({ layout:"admin-workspace",middleware:["auth","role-auth"],authAllowedRoles:["admin"] });
const store=useProductsStore();const draft=ref<ProductCategoryDocument|null>(null);
const flattenCategories=(categories:typeof store.categories):ProductCategoryDocument[]=>categories.flatMap(category=>[category,...flattenCategories(category.children)]);
const flatCategories=computed(()=>flattenCategories(store.categories));
onMounted(()=>store.loadCategories());
const edit=(category:ProductCategoryDocument)=>{draft.value=structuredClone(category)};
const createCategory=(parentId:string|null=null)=>{const id=crypto.randomUUID();draft.value={_id:`product_category:${id}`,type:"product_category",id,parentId,name:"Untitled category",slug:`category-${id.slice(0,8)}`,description:"",image:"",visible:false,sortOrder:flatCategories.value.length,createdAt:"",updatedAt:""}};
const save=async()=>{if(!draft.value)return;const category={...draft.value};const response=category._rev?await $fetch<{data:ProductCategoryDocument}>(`/api/admin/products/categories/${encodeURIComponent(category.id)}`,{method:"PUT",body:{category,expectedRevision:category._rev}}):await $fetch<{data:ProductCategoryDocument}>("/api/admin/products/categories",{method:"POST",body:category});draft.value=response.data;await store.loadCategories()};
</script>
<template><ProductAdminFrame eyebrow="Storefront taxonomy" title="Categories" description="Edit a shopper-facing hierarchy, separate from visual form categories and sections."><template #actions><button type="button" @click="createCategory(null)">New category</button><button type="button" :disabled="!draft" @click="save">Save category</button></template><div class="category-workbench pa-grid"><aside class="category-list pa-card"><button v-for="category in flatCategories" :key="category.id" type="button" class="pa-list-item" @click="edit(category)"><span>{{ category.parentId?'↳':'Root' }}</span><strong>{{ category.name }}</strong><small>/{{ category.slug }}</small></button></aside><form v-if="draft" class="category-form pa-card" @submit.prevent="save"><label>Name<input v-model="draft.name" /></label><label>Slug<input v-model="draft.slug" /></label><label>Parent<select v-model="draft.parentId"><option :value="null">Root</option><option v-for="category in flatCategories.filter(item=>item.id!==draft?.id)" :key="category.id" :value="category.id">{{ category.name }}</option></select></label><label>Sort order<input v-model.number="draft.sortOrder" type="number" min="0" /></label><label class="wide">Description<textarea v-model="draft.description" /></label><label class="wide">Image URL<input v-model="draft.image" /></label><label class="visible-option"><input v-model="draft.visible" type="checkbox" /> Visible</label></form><div v-else class="empty pa-empty">Select a category or create a new one.</div></div></ProductAdminFrame></template>
<style scoped>
.category-workbench { grid-template-columns: minmax(15rem, 18rem) minmax(0, 1fr); align-items: start; gap: 1.25rem; }
.category-list { display: grid; align-content: start; gap: 0.35rem; padding: 0.75rem; }
.category-list button { display: grid; gap: 0.15rem; min-height: 3.5rem; }
.category-list button span { color: var(--pa-accent); font-size: 0.72rem; font-weight: 700; }
.category-list button small { color: var(--pa-text-muted); }
.category-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.category-form label { display: grid; gap: 0.4rem; }
.category-form .wide { grid-column: 1 / -1; }
.visible-option { display: flex !important; min-height: 2.75rem; align-items: center; gap: 0.5rem !important; }
.empty { min-height: 18rem; }
@media(max-width:800px) { .category-workbench, .category-form { grid-template-columns: minmax(0, 1fr); } .category-form .wide { grid-column: auto; } }
</style>
