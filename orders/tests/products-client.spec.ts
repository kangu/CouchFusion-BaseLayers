import { describe, expect, it, vi } from "vitest";
import type { ProductAggregate } from "#products/app/utils/commerce-documents";
import type { ProductInventoryDocument } from "#products/app/types/products";
import {
  createOrdersProductsClient,
  mapProductAggregateToLegacy,
} from "../server/utils/products-client";

const now = "2026-07-19T23:00:00.000Z";

describe("orders products client", () => {
  it("maps the products aggregate and inventory to the legacy response", () => {
    const aggregate: ProductAggregate = {
      product: {
        _id: "product:legacy:old",
        _rev: "2-product",
        type: "product",
        productTypeId: "legacy-kids-store",
        schemaVersion: 1,
        commerceMode: "simple",
        name: "Bracelet",
        slug: "bracelet",
        status: "active",
        categoryIds: [],
        values: {
          "legacy-kids-store-description": "Handmade",
          "legacy-kids-store-tags": ["silver"],
          "legacy-kids-store-image": { url: "/bracelet.jpg", transforms: ["w-800"] },
          "legacy-kids-store-sort-order": 2,
          "legacy-kids-store-featured": true,
        },
        legacyAliases: ["product:old", "bracelet"],
        createdAt: now,
        updatedAt: now,
      },
      skus: [
        {
          _id: "product_sku:legacy:old:default",
          _rev: "3-sku",
          type: "product_sku",
          productId: "product:legacy:old",
          code: "BRACELET",
          name: "Bracelet",
          status: "active",
          price: 129,
          currency: "RON",
          isDefault: true,
          values: {},
          createdAt: now,
          updatedAt: now,
        },
      ],
    };
    const inventory: ProductInventoryDocument = {
      _id: "product_inventory:product_sku:legacy:old:default",
      _rev: "4-stock",
      type: "product_inventory",
      skuId: "product_sku:legacy:old:default",
      available: 8,
      reserved: 2,
      updatedAt: now,
    };

    expect(mapProductAggregateToLegacy(aggregate, inventory)).toMatchObject({
      _id: "product:legacy:old",
      _rev: "2-product",
      type: "orders_product",
      slug: "bracelet",
      description: "Handmade",
      priceRon: 129,
      stock: 8,
      image: "/bracelet.jpg",
      imageImagekitTransforms: ["w-800"],
      tags: ["silver"],
      featured: true,
      sortOrder: 2,
    });
  });

  it("updates a migrated product by its canonical products-layer id", async () => {
    const aggregate = {
      product: {
        _id: "product:legacy:old",
        _rev: "2-product",
        type: "product",
        productTypeId: "legacy-kids-store",
        schemaVersion: 1,
        commerceMode: "simple",
        name: "Bracelet",
        slug: "bracelet",
        status: "active",
        categoryIds: [],
        values: {},
        createdAt: now,
        updatedAt: now,
      },
      skus: [{
        _id: "product_sku:legacy:old:default",
        type: "product_sku",
        productId: "product:legacy:old",
        code: "BRACELET",
        name: "Bracelet",
        status: "active",
        price: 129,
        currency: "RON",
        isDefault: true,
        values: {},
        createdAt: now,
        updatedAt: now,
      }],
    } satisfies ProductAggregate;
    const saveProduct = vi.fn().mockResolvedValue(aggregate);
    const catalog = {
      getProductAggregate: vi.fn().mockResolvedValue(aggregate),
      saveProduct,
    };
    const inventory = {
      getInventory: vi.fn().mockResolvedValue(null),
      setInventory: vi.fn().mockResolvedValue({
        _id: "product_inventory:product_sku:legacy:old:default",
        type: "product_inventory",
        skuId: "product_sku:legacy:old:default",
        available: 8,
        reserved: 0,
        updatedAt: now,
      }),
    };
    const client = createOrdersProductsClient(catalog as any, inventory as any);

    await client.updateLegacyProduct(
      aggregate.product._id,
      { name: "Bracelet", slug: "bracelet", stock: 8 },
      "admin",
    );

    expect(saveProduct.mock.calls[0][0].id).toBe("legacy:old");
  });
});
