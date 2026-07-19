import { describe, expect, it } from "vitest";
import type { ProductAggregate } from "../app/utils/commerce-documents";
import type { ProductSchemaVersionDocument } from "../app/types/schema";
import { mapPublicProductAggregate } from "../server/services/catalog-service";

const now = "2026-07-19T16:00:00.000Z";

describe("public product mapping", () => {
  it("redacts private values, revisions, and inactive SKUs", () => {
    const aggregate: ProductAggregate = {
      product: {
        _id: "product:bracelet",
        _rev: "2-secret",
        type: "product",
        productTypeId: "standard",
        schemaVersion: 2,
        commerceMode: "simple",
        name: "Bracelet",
        slug: "bracelet",
        status: "active",
        categoryIds: [],
        values: { public: "shown", private: "hidden", retired: "hidden" },
        createdAt: now,
        updatedAt: now,
      },
      skus: [
        {
          _id: "product_sku:bracelet:default",
          _rev: "3-secret",
          type: "product_sku",
          productId: "product:bracelet",
          code: "BRACELET",
          name: "Bracelet",
          status: "active",
          price: 129,
          currency: "RON",
          isDefault: true,
          values: { skuPublic: "shown", skuPrivate: "hidden" },
          createdAt: now,
          updatedAt: now,
        },
        {
          _id: "product_sku:bracelet:old",
          type: "product_sku",
          productId: "product:bracelet",
          code: "OLD",
          name: "Old",
          status: "archived",
          price: 99,
          currency: "RON",
          isDefault: false,
          values: {},
          createdAt: now,
          updatedAt: now,
        },
      ],
    };
    const schema = {
      definitions: {
        public: { id: "public", scope: "product", public: true },
        private: { id: "private", scope: "product", public: false },
        skuPublic: { id: "skuPublic", scope: "sku", public: true },
        skuPrivate: { id: "skuPrivate", scope: "sku", public: false },
      },
    } as unknown as ProductSchemaVersionDocument;

    const result = mapPublicProductAggregate(aggregate, schema);

    expect(result).toMatchObject({
      id: "bracelet",
      commerceMode: "simple",
      values: { public: "shown" },
      defaultSku: { code: "BRACELET", values: { skuPublic: "shown" } },
    });
    expect(result).not.toHaveProperty("_rev");
    expect(result.skus).toHaveLength(1);
    expect(result.skus[0]).not.toHaveProperty("_rev");
  });
});
