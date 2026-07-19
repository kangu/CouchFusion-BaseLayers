<script setup lang="ts">
import type { ProductFieldDefinitionDocument } from "../../../types/schema";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import { useProductSchemaStore } from "../../../stores/product-schema";
definePageMeta({ layout:"admin-workspace",middleware:["auth","role-auth"],authAllowedRoles:["admin"] });
const store=useProductSchemaStore();onMounted(()=>store.loadWorkspace());
const createField=async()=>{const id=crypto.randomUUID();const body={id,key:`field_${store.fields.length+1}`,label:"Untitled field",description:"",helpText:"",rendererId:"core:text",valueType:"string",cardinality:"one",scope:"product",options:[],required:false,public:true,status:"active"};await $fetch("/api/admin/products/schema/fields",{method:"POST",body});await store.loadWorkspace()};
</script>
<template><ProductAdminFrame eyebrow="Typed vocabulary" title="Fields" description="Fields are reusable typed definitions. Layout placement belongs to product types and fragments, never to the definition itself."><template #actions><button type="button" @click="createField">New field</button></template><div class="field-ledger"><article v-for="field in store.fields" :key="field.id"><span>{{ field.valueType }} / {{ field.scope }}</span><h3>{{ field.label }}</h3><code>{{ field.key }}</code><em>{{ field.rendererId }}</em></article></div></ProductAdminFrame></template>
<style scoped>.field-ledger{display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:.8rem}.field-ledger article{display:grid;gap:.45rem;border:1px solid #d8cec0;background:#fffdf8;padding:1rem}.field-ledger span{color:#d9480f;font-size:.6rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase}.field-ledger h3{margin:0;font:600 1.15rem/1 Georgia,serif}.field-ledger code,.field-ledger em{color:#7e7366;font-size:.7rem;font-style:normal}</style>
