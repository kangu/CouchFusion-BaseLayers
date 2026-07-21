import { defineStore } from "pinia";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductTypeDocument,
} from "../types/schema";

interface ApiEnvelope<T> {
  data: T;
  issues: Array<{ fieldId?: string; message: string }>;
}

export const useProductSchemaStore = defineStore("products-schema", {
  state: () => ({
    fields: [] as ProductFieldDefinitionDocument[],
    fragments: [] as ProductFormFragmentDocument[],
    rendererIds: [] as string[],
    productTypes: [] as ProductTypeDocument[],
    loading: false,
    saving: false,
    deleting: false,
  }),
  actions: {
    async loadProductTypes() {
      const response = await $fetch<ApiEnvelope<ProductTypeDocument[]>>(
        "/api/admin/products/types",
      );
      this.productTypes = response.data;
      return response.data;
    },
    async loadWorkspace() {
      this.loading = true;
      try {
        const [fields, fragments, rendererIds, productTypes] = await Promise.all([
          $fetch<ApiEnvelope<ProductFieldDefinitionDocument[]>>(
            "/api/admin/products/fields",
          ),
          $fetch<ApiEnvelope<ProductFormFragmentDocument[]>>(
            "/api/admin/products/fragments",
          ),
          $fetch<ApiEnvelope<string[]>>(
            "/api/admin/products/renderers",
          ),
          this.loadProductTypes(),
        ]);
        this.fields = fields.data;
        this.fragments = fragments.data;
        this.rendererIds = rendererIds.data;
        this.productTypes = productTypes;
      } finally {
        this.loading = false;
      }
    },
    async saveField(field: ProductFieldDefinitionDocument) {
      this.saving = true;
      try {
        const isNew = !field._rev;
        const response = await $fetch<ApiEnvelope<ProductFieldDefinitionDocument>>(
          isNew
            ? "/api/admin/products/fields"
            : `/api/admin/products/fields/${encodeURIComponent(field.id)}`,
          { method: isNew ? "POST" : "PUT", body: field },
        );
        const index = this.fields.findIndex((item) => item.id === field.id);
        this.fields = index >= 0
          ? this.fields.map((item, itemIndex) =>
              itemIndex === index ? response.data : item,
            )
          : [...this.fields, response.data];
        return response.data;
      } finally {
        this.saving = false;
      }
    },
    async saveFragment(fragment: ProductFormFragmentDocument) {
      this.saving = true;
      try {
        const isNew = !fragment._rev;
        const response = await $fetch<ApiEnvelope<ProductFormFragmentDocument>>(
          isNew
            ? "/api/admin/products/fragments"
            : `/api/admin/products/fragments/${encodeURIComponent(fragment.id)}`,
          { method: isNew ? "POST" : "PUT", body: fragment },
        );
        const index = this.fragments.findIndex(
          (item) => item.id === fragment.id,
        );
        if (index >= 0) this.fragments[index] = response.data;
        else this.fragments.push(response.data);
        return response.data;
      } finally {
        this.saving = false;
      }
    },
    async deleteFragment(fragment: ProductFormFragmentDocument) {
      if (!fragment._rev) return;
      this.deleting = true;
      try {
        await $fetch(
          `/api/admin/products/fragments/${encodeURIComponent(fragment.id)}`,
          { method: "DELETE", body: { revision: fragment._rev } },
        );
        this.fragments = this.fragments.filter(
          (item) => item.id !== fragment.id,
        );
      } finally {
        this.deleting = false;
      }
    },
    async saveType(type: ProductTypeDocument) {
      this.saving = true;
      try {
        const isNew = !type._rev;
        const response = await $fetch<ApiEnvelope<ProductTypeDocument>>(
          isNew
            ? "/api/admin/products/types"
            : `/api/admin/products/types/${encodeURIComponent(type.id)}`,
          { method: isNew ? "POST" : "PUT", body: type },
        );
        const index = this.productTypes.findIndex(
          (item) => item.id === type.id,
        );
        if (index >= 0) this.productTypes[index] = response.data;
        else this.productTypes.push(response.data);
        return response.data;
      } finally {
        this.saving = false;
      }
    },
    async deleteType(type: ProductTypeDocument) {
      if (!type._rev) return;
      this.deleting = true;
      try {
        await $fetch(
          `/api/admin/products/types/${encodeURIComponent(type.id)}`,
          { method: "DELETE", body: { revision: type._rev } },
        );
        this.productTypes = this.productTypes.filter(
          (item) => item.id !== type.id,
        );
      } finally {
        this.deleting = false;
      }
    },
  },
});
