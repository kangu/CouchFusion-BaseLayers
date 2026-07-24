import { describe, expect, it } from "vitest";
import type { ProductAggregate } from "../app/utils/commerce-documents";
import { mapPublicProductAggregate } from "../server/services/catalog-service";
import {
  embeddedField,
  embeddedForm,
  embeddedProductType,
} from "./fixtures/product-type";

const now = "2026-07-19T16:00:00.000Z";

describe("public product mapping", () => {
  it("redacts private values, revisions, and inactive SKUs", () => {
    const aggregate: ProductAggregate = {
      product: {
        _id: "product:bracelet",
        _rev: "2-secret",
        type: "product",
        productTypeId: "standard",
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
    const productType = embeddedProductType({
      _id: "product_type:standard",
      id: "standard",
      name: "Standard",
      slug: "standard",
      form: embeddedForm([
        embeddedField("public", "text", { scope: "product", public: true }),
        embeddedField("private", "text", { scope: "product", public: false }),
        embeddedField("skuPublic", "text", { scope: "sku", public: true }),
        embeddedField("skuPrivate", "text", { scope: "sku", public: false }),
      ]),
    });

    const result = mapPublicProductAggregate(aggregate, productType);

    expect(result).toMatchObject({
      id: "bracelet",
      commerceMode: "simple",
      values: { public: "shown" },
      defaultSku: { code: "BRACELET", values: { skuPublic: "shown" } },
    });
    expect(result).not.toHaveProperty("_rev");
    expect(result).not.toHaveProperty("schemaVersion");
    expect(result.skus).toHaveLength(1);
    expect(result.skus[0]).not.toHaveProperty("_rev");
  });
});
