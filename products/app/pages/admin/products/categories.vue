<script setup lang="ts">
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import { useProductsStore } from "../../../stores/products";
definePageMeta({ layout:"admin-workspace",middleware:["auth","role-auth"],authAllowedRoles:["admin"] });
const store=useProductsStore();onMounted(()=>store.loadCategories());
const createRoot=async()=>{const id=crypto.randomUUID();await $fetch("/api/admin/products/categories",{method:"POST",body:{id,parentId:null,name:"Untitled category",slug:`category-${id.slice(0,8)}`,description:"",image:"",visible:false,sortOrder:store.categories.length}});await store.loadCategories()};
</script>
<template><ProductAdminFrame eyebrow="Storefront taxonomy" title="Categories" description="A navigational tree for shoppers. This hierarchy is separate from the visual categories inside product forms."><template #actions><button type="button" @click="createRoot">New root</button></template><div class="category-tree"><article v-for="root in store.categories" :key="root.id"><span>{{ root.visible?'visible':'hidden' }}</span><h3>{{ root.name }}</h3><p>/{{ root.slug }}</p><div v-for="child in root.children" :key="child.id" class="category-child">↳ {{ child.name }}</div></article></div></ProductAdminFrame></template>
<style scoped>.category-tree{display:grid;gap:.75rem}.category-tree article{border-left:4px solid #29241f;background:#f3ece1;padding:1rem 1.2rem}.category-tree span{float:right;color:#d9480f;font-size:.6rem;font-weight:800;text-transform:uppercase}.category-tree h3{margin:0;font:600 1.2rem/1 Georgia,serif}.category-tree p{margin:.35rem 0;color:#82776a;font-size:.72rem}.category-child{margin-top:.5rem;border-top:1px dashed #c7bcad;padding:.55rem 0 0 1rem;font-size:.82rem}</style>
