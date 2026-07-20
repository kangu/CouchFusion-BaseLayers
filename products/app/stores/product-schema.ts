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
        const [fields, fragments, productTypes] = await Promise.all([
          $fetch<ApiEnvelope<ProductFieldDefinitionDocument[]>>(
            "/api/admin/products/fields",
          ),
          $fetch<ApiEnvelope<ProductFormFragmentDocument[]>>(
            "/api/admin/products/fragments",
          ),
          this.loadProductTypes(),
        ]);
        this.fields = fields.data;
        this.fragments = fragments.data;
        this.productTypes = productTypes;
      } finally {
        this.loading = false;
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
