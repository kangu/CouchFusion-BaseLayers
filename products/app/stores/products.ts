import { defineStore } from "pinia";
import type { ProductCategoryNode } from "../utils/category-tree";
import type { ProductAggregate } from "../utils/commerce-documents";
import type {
  CatalogProductPage,
  SaveProductInput,
} from "../../server/services/catalog-service";
import type { ProductInventoryDocument } from "../types/products";
import { replaceProductInventory } from "../utils/product-inventory-editor";

interface ApiEnvelope<T> {
  data: T;
  issues: Array<{ fieldId?: string; message: string }>;
}

export const useProductsStore = defineStore("products-catalog", {
  state: () => ({
    page: { items: [], nextCursor: null } as CatalogProductPage,
    categories: [] as ProductCategoryNode[],
    active: null as ProductAggregate | null,
    loading: false,
    saving: false,
    savingInventory: false,
    issues: [] as Array<{ fieldId?: string; message: string }>,
  }),
  actions: {
    async loadCatalog(cursor?: string) {
      this.loading = true;
      try {
        const response = await $fetch<ApiEnvelope<CatalogProductPage>>(
          "/api/admin/products",
          { query: { cursor, limit: 30 } },
        );
        this.page = response.data;
      } finally {
        this.loading = false;
      }
    },
    async loadCategories() {
      const response = await $fetch<ApiEnvelope<ProductCategoryNode[]>>(
        "/api/admin/products/categories",
      );
      this.categories = response.data;
    },
    async loadProduct(id: string) {
      this.loading = true;
      try {
        const response = await $fetch<ApiEnvelope<ProductAggregate>>(
          `/api/admin/products/${encodeURIComponent(id)}`,
        );
        this.active = response.data;
        return response.data;
      } finally {
        this.loading = false;
      }
    },
    async saveProduct(product: SaveProductInput, expectedRevision?: string) {
      this.saving = true;
      this.issues = [];
      try {
        const response = expectedRevision
          ? await $fetch<ApiEnvelope<ProductAggregate>>(
              `/api/admin/products/${encodeURIComponent(product.id)}`,
              {
                method: "PUT",
                body: { product, expectedRevision },
              },
            )
          : await $fetch<ApiEnvelope<ProductAggregate>>("/api/admin/products", {
              method: "POST",
              body: product,
            });
        this.active = response.data;
        return response.data;
      } catch (error: any) {
        this.issues = error?.data?.issues ?? [];
        throw error;
      } finally {
        this.saving = false;
      }
    },
    async saveInventory(skuId: string, available: number, expectedRevision?: string) {
      this.savingInventory = true;
      try {
        const response = await $fetch<ApiEnvelope<ProductInventoryDocument>>(
          `/api/admin/products/inventory/${encodeURIComponent(skuId)}`,
          { method: "PUT", body: { available, expectedRevision } },
        );
        if (this.active) {
          this.active.inventory = replaceProductInventory(this.active.inventory ?? [], response.data);
        }
        return response.data;
      } finally {
        this.savingInventory = false;
      }
    },
  },
});
