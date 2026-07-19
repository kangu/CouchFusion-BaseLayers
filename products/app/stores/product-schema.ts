import { defineStore } from "pinia";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductSchemaVersionDocument,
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
    activeVersion: null as ProductSchemaVersionDocument | null,
    loading: false,
    saving: false,
    publishing: false,
  }),
  actions: {
    async loadWorkspace() {
      this.loading = true;
      try {
        const [fields, fragments, productTypes] = await Promise.all([
          $fetch<ApiEnvelope<ProductFieldDefinitionDocument[]>>(
            "/api/admin/products/schema/fields",
          ),
          $fetch<ApiEnvelope<ProductFormFragmentDocument[]>>(
            "/api/admin/products/schema/fragments",
          ),
          $fetch<ApiEnvelope<ProductTypeDocument[]>>(
            "/api/admin/products/schema/types",
          ),
        ]);
        this.fields = fields.data;
        this.fragments = fragments.data;
        this.productTypes = productTypes.data;
      } finally {
        this.loading = false;
      }
    },
    async loadVersion(typeId: string, version: number) {
      const response = await $fetch<ApiEnvelope<ProductSchemaVersionDocument>>(
        `/api/admin/products/schema/types/${encodeURIComponent(typeId)}/versions/${version}`,
      );
      this.activeVersion = response.data;
      return response.data;
    },
    async saveType(type: ProductTypeDocument) {
      this.saving = true;
      try {
        const response = await $fetch<ApiEnvelope<ProductTypeDocument>>(
          `/api/admin/products/schema/types/${encodeURIComponent(type.id)}`,
          { method: "PUT", body: type },
        );
        const index = this.productTypes.findIndex((item) => item.id === type.id);
        if (index >= 0) this.productTypes[index] = response.data;
        else this.productTypes.push(response.data);
        return response.data;
      } finally {
        this.saving = false;
      }
    },
    async publishType(type: ProductTypeDocument) {
      if (!type._rev) throw new Error("Schema revision required");
      this.publishing = true;
      try {
        const response = await $fetch<ApiEnvelope<ProductSchemaVersionDocument>>(
          `/api/admin/products/schema/types/${encodeURIComponent(type.id)}/publish`,
          { method: "POST", body: { revision: type._rev } },
        );
        this.activeVersion = response.data;
        return response.data;
      } finally {
        this.publishing = false;
      }
    },
  },
});
