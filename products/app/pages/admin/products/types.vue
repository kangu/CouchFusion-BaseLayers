<script setup lang="ts">
import type { ProductTypeDocument } from "../../../types/schema";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import ProductFormBuilder from "../../../components/builder/ProductFormBuilder.vue";
import ProductSchemaDiff from "../../../components/builder/ProductSchemaDiff.vue";
import { useProductSchemaStore } from "../../../stores/product-schema";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
const store = useProductSchemaStore();
const selectedId = ref("");
const draft = ref<ProductTypeDocument | null>(null);
onMounted(() => store.loadWorkspace());
watch(selectedId, async (id) => {
  const source = store.productTypes.find((item) => item.id === id);
  draft.value = source ? structuredClone(source) : null;
  if (source?.publishedVersion) await store.loadVersion(source.id, source.publishedVersion);
  else store.activeVersion = null;
});
const createType = () => {
  const index = store.productTypes.length + 1;
  const id = `product-type-${index}`;
  draft.value = {
    _id: `product_type:${id}`,
    type: "product_type",
    id,
    name: `Product type ${index}`,
    slug: id,
    status: "draft",
    commerceMode: "simple",
    fragmentIds: [],
    localLayout: { categories: [] },
    publishedVersion: null,
    createdAt: "",
    updatedAt: "",
  };
  selectedId.value = "";
  store.activeVersion = null;
};
const toggleFragment = (fragmentId: string, enabled: boolean) => {
  if (!draft.value) return;
  draft.value.fragmentIds = enabled
    ? Array.from(new Set([...draft.value.fragmentIds, fragmentId]))
    : draft.value.fragmentIds.filter((id) => id !== fragmentId);
};
const save = async () => {
  if (!draft.value) return;
  const saved = await store.saveType(draft.value);
  draft.value = saved;
  selectedId.value = saved.id;
};
const publish = async () => { if (draft.value) await store.publishType(draft.value); };
</script>

<template>
  <ProductAdminFrame eyebrow="Schema architecture" title="Product types" description="Compose reusable fragments with type-local visual categories and sections, then publish an immutable form contract.">
    <template #actions><button type="button" @click="createType">New type</button><button type="button" :disabled="!draft || store.saving" @click="save">Save draft</button><button type="button" :disabled="!draft?._rev || store.publishing" @click="publish">Publish</button></template>
    <div class="schema-workbench">
      <aside>
        <label>Type<select v-model="selectedId"><option value="">Select…</option><option v-for="type in store.productTypes" :key="type.id" :value="type.id">{{ type.name }} · v{{ type.publishedVersion ?? 'draft' }}</option></select></label>
        <template v-if="draft">
          <label>Name<input v-model="draft.name" /></label><label>Slug<input v-model="draft.slug" /></label>
          <label>Commerce mode<select v-model="draft.commerceMode"><option value="simple">Simple / one SKU</option><option value="variant">Product with SKUs</option></select></label>
          <fieldset><legend>Reusable fragments</legend><label v-for="fragment in store.fragments" :key="fragment.id" class="fragment-choice"><input type="checkbox" :checked="draft.fragmentIds.includes(fragment.id)" @change="toggleFragment(fragment.id, ($event.target as HTMLInputElement).checked)" />{{ fragment.name }}</label></fieldset>
          <ProductSchemaDiff :before="store.activeVersion?.layout" :after="draft.localLayout" />
        </template>
      </aside>
      <ProductFormBuilder v-if="draft" v-model="draft.localLayout" :definitions="store.fields" />
    </div>
  </ProductAdminFrame>
</template>

<style scoped>.schema-workbench{display:grid;grid-template-columns:18rem minmax(0,1fr);gap:1.5rem}.schema-workbench aside{display:grid;align-content:start;gap:1rem;border-top:3px solid #28231e;background:#eee6da;padding:1rem}.schema-workbench label{display:grid;gap:.5rem;font-size:.65rem;font-weight:800;text-transform:uppercase}.schema-workbench input,.schema-workbench select{border:0;border-bottom:1px solid #302a24;background:transparent;padding:.6rem 0}.schema-workbench fieldset{display:grid;gap:.55rem;border:1px solid #c9beaf}.fragment-choice{display:flex!important;grid-template-columns:auto 1fr;align-items:center;text-transform:none!important}@media(max-width:850px){.schema-workbench{grid-template-columns:1fr}}</style>
