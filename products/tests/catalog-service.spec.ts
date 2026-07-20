import { describe, expect, it } from "vitest";
import type {
  ProductDocument,
  ProductSkuDocument,
} from "../app/types/products";
import type { ProductTypeDocument } from "../app/types/schema";
import {
  createCatalogService,
  type CatalogPersistence,
  type SaveProductInput,
} from "../server/services/catalog-service";

const now = "2026-07-19T16:00:00.000Z";

const productType: ProductTypeDocument = {
  _id: "product_type:standard",
  _rev: "1-type",
  type: "product_type",
  id: "standard",
  name: "Standard",
  slug: "standard",
  commerceMode: "simple",
  fragmentIds: [],
  localLayout: { categories: [] },
  resolvedLayout: { categories: [] },
  definitions: {
    "field-material": {
      type: "product_field_definition",
      id: "field-material",
      key: "material",
      label: "Material",
      description: "",
      helpText: "",
      rendererId: "core:text",
      valueType: "string",
      cardinality: "one",
      scope: "product",
      options: [],
      required: true,
      public: true,
      status: "active",
      createdAt: now,
      updatedAt: now,
    },
  },
  createdAt: now,
  updatedAt: now,
};

const input = (overrides: Partial<SaveProductInput> = {}): SaveProductInput => ({
  id: "bracelet",
  productTypeId: "standard",
  commerceMode: "simple",
  name: "Bracelet",
  slug: "bracelet",
  status: "active",
  categoryIds: [],
  values: { "field-material": "silver", retired: "preserve" },
  simpleSku: {
    code: "BRACELET",
    name: "Bracelet",
    status: "active",
    price: 129,
    currency: "ron",
    values: {},
  },
  skus: [],
  ...overrides,
});

const createPersistence = () => {
  const products = new Map<string, ProductDocument>();
  const skus = new Map<string, ProductSkuDocument>();
  const writes: Array<ProductDocument | ProductSkuDocument> = [];
  const claims: string[] = [];
  const persistence: CatalogPersistence = {
    getProduct: async (id) => products.get(id) ?? null,
    getSkus: async (productId) =>
      Array.from(skus.values()).filter((sku) => sku.productId === productId),
    getProductType: async () => structuredClone(productType),
    claimProductType: async (type, productId) => {
      claims.push(productId);
      return {
        ...structuredClone(type),
        _rev: "2-claimed",
        productReferences: Array.from(
          new Set([...(type.productReferences ?? []), productId]),
        ),
      };
    },
    releaseProductTypeClaim: async () => undefined,
    findProductBySlug: async (slug) =>
      Array.from(products.values()).find((product) => product.slug === slug) ?? null,
    findProductByAlias: async (alias) =>
      Array.from(products.values()).find((product) => product.legacyAliases?.includes(alias)) ?? null,
    findSkuByCode: async (code) =>
      Array.from(skus.values()).find((sku) => sku.code === code) ?? null,
    putDocuments: async (documents) => {
      writes.push(...structuredClone(documents));
      for (const document of documents) {
        if (document.type === "product") products.set(document._id, document);
        else skus.set(document._id, document);
      }
    },
    listProducts: async () => ({
      items: Array.from(products.values()),
      nextCursor: null,
    }),
  };
  return { persistence, products, skus, writes, claims };
};

describe("catalog service", () => {
  it("validates against the current type and writes a simple aggregate", async () => {
    const { persistence, writes, claims } = createPersistence();
    const service = createCatalogService(persistence, () => now);

    const aggregate = await service.saveProduct(input(), undefined, "radu");

    expect(writes.map((document) => document.type)).toEqual([
      "product",
      "product_sku",
    ]);
    expect(claims).toEqual(["product:bracelet"]);
    expect(aggregate.product).toMatchObject({
      values: { "field-material": "silver", retired: "preserve" },
    });
    expect(aggregate.product).not.toHaveProperty("schemaVersion");
    expect(aggregate.skus[0]).toMatchObject({
      code: "BRACELET",
      currency: "RON",
      isDefault: true,
    });
  });

  it("claims the type before creating a product", async () => {
    const { persistence } = createPersistence();
    const events: string[] = [];
    persistence.claimProductType = async (type, productId) => {
      events.push(`claim:${productId}`);
      return { ...type, _rev: "2-claimed", productReferences: [productId] };
    };
    persistence.putDocuments = async () => {
      events.push("write-product");
    };
    const service = createCatalogService(persistence, () => now);

    await service.saveProduct(input(), undefined, "radu");

    expect(events).toEqual(["claim:product:bracelet", "write-product"]);
  });

  it("rejects stale revisions and conflicting slugs before writing", async () => {
    const { persistence, products, writes } = createPersistence();
    products.set("product:existing", {
      _id: "product:existing",
      _rev: "3-existing",
      type: "product",
      productTypeId: "standard",
      commerceMode: "simple",
      name: "Existing",
      slug: "taken",
      status: "active",
      categoryIds: [],
      values: {},
      createdAt: now,
      updatedAt: now,
    });
    products.set("product:bracelet", {
      ...products.get("product:existing")!,
      _id: "product:bracelet",
      _rev: "2-current",
      slug: "bracelet",
    });
    const service = createCatalogService(persistence, () => now);

    await expect(
      service.saveProduct(input(), "1-stale", "radu"),
    ).rejects.toThrow("PRODUCT_CONFLICT");
    await expect(
      service.saveProduct(input({ slug: "taken" }), "2-current", "radu"),
    ).rejects.toThrow("PRODUCT_SLUG_CONFLICT");
    expect(writes).toHaveLength(0);
  });

  it("returns field-addressable validation failures", async () => {
    const { persistence, writes } = createPersistence();
    const service = createCatalogService(persistence, () => now);

    await expect(
      service.saveProduct(input({ values: {} }), undefined, "radu"),
    ).rejects.toMatchObject({
      code: "PRODUCT_VALIDATION_FAILED",
      issues: [expect.objectContaining({ fieldId: "field-material" })],
    });
    expect(writes).toHaveLength(0);
  });

  it("validates fields from their current placement scope and overrides", async () => {
    const { persistence } = createPersistence();
    persistence.getProductType = async () => ({
      ...structuredClone(productType),
      resolvedLayout: {
        categories: [{
          id: "content",
          title: "Content",
          description: "",
          sections: [{
            id: "product-only",
            title: "Product",
            description: "",
            placements: [{
              id: "material-product",
              fieldId: "field-material",
              scope: "product",
              required: true,
              width: "full",
              visible: true,
            }],
          }],
        }],
      },
      definitions: {
        "field-material": {
          ...structuredClone(productType.definitions["field-material"]!),
          scope: "both",
          required: false,
        },
      },
    });
    const service = createCatalogService(persistence, () => now);

    await expect(
      service.saveProduct(input({ values: {} }), undefined, "radu"),
    ).rejects.toMatchObject({
      issues: [expect.objectContaining({ fieldId: "field-material" })],
    });
    await expect(service.saveProduct(input(), undefined, "radu")).resolves.toBeTruthy();
  });

  it("loads active public products with their current type contract", async () => {
    const { persistence, products, skus } = createPersistence();
    products.set("product:bracelet", {
      _id: "product:bracelet",
      _rev: "2-private",
      type: "product",
      productTypeId: "standard",
      commerceMode: "simple",
      name: "Bracelet",
      slug: "bracelet",
      status: "active",
      categoryIds: [],
      values: { "field-material": "silver" },
      createdAt: now,
      updatedAt: now,
    });
    skus.set("product_sku:bracelet:default", {
      _id: "product_sku:bracelet:default",
      _rev: "3-private",
      type: "product_sku",
      productId: "product:bracelet",
      code: "BRACELET",
      name: "Bracelet",
      status: "active",
      price: 129,
      currency: "RON",
      isDefault: true,
      values: {},
      createdAt: now,
      updatedAt: now,
    });
    persistence.getProductType = async (productTypeId) => {
      expect(productTypeId).toBe("standard");
      return structuredClone(productType);
    };
    const service = createCatalogService(persistence, () => now);

    const result = await service.getPublicProductBySlug("bracelet");

    expect(result).toMatchObject({
      id: "bracelet",
      defaultSku: { code: "BRACELET" },
    });
    expect(result).not.toHaveProperty("_rev");
    expect(result).not.toHaveProperty("schemaVersion");
  });

  it("archives an aggregate and prevents direct simple-SKU editing", async () => {
    const { persistence, products, skus, writes } = createPersistence();
    products.set("product:bracelet", {
      _id: "product:bracelet",
      _rev: "2-current",
      type: "product",
      productTypeId: "standard",
      commerceMode: "simple",
      name: "Bracelet",
      slug: "bracelet",
      status: "active",
      categoryIds: [],
      values: { "field-material": "silver" },
      createdAt: now,
      updatedAt: now,
    });
    skus.set("product_sku:bracelet:default", {
      _id: "product_sku:bracelet:default",
      _rev: "3-sku",
      type: "product_sku",
      productId: "product:bracelet",
      code: "BRACELET",
      name: "Bracelet",
      status: "active",
      price: 129,
      currency: "RON",
      isDefault: true,
      values: {},
      createdAt: now,
      updatedAt: now,
    });
    const service = createCatalogService(persistence, () => now);

    await expect(
      service.saveProductSku(
        "bracelet",
        {
          id: "other",
          code: "OTHER",
          name: "Other",
          status: "active",
          price: 100,
          currency: "RON",
          values: {},
        },
        undefined,
        "radu",
      ),
    ).rejects.toThrow("SIMPLE_SKU_IS_MANAGED");

    const archived = await service.archiveProduct(
      "bracelet",
      "2-current",
      "radu",
    );
    expect(archived.product.status).toBe("archived");
    expect(archived.skus[0]?.status).toBe("archived");
    expect(writes).toHaveLength(2);
  });

  it("resolves migrated products by a legacy document id", async () => {
    const { persistence, products } = createPersistence();
    products.set("product:legacy:old", {
      _id: "product:legacy:old",
      type: "product",
      productTypeId: "standard",
      commerceMode: "simple",
      name: "Legacy",
      slug: "legacy",
      status: "active",
      categoryIds: [],
      values: {},
      legacyAliases: ["product:old", "old"],
      createdAt: now,
      updatedAt: now,
    });
    const service = createCatalogService(persistence, () => now);

    expect((await service.getProductAggregate("product:old"))?.product._id)
      .toBe("product:legacy:old");
  });

  it("rejects invalid stable commerce fields before persistence", async () => {
    const { persistence, writes } = createPersistence();
    const service = createCatalogService(persistence, () => now);

    await expect(service.saveProduct(input({
      status: "published" as any,
      simpleSku: {
        ...input().simpleSku!,
        price: Number.NaN,
        currency: "ron!",
      },
    }), undefined, "radu")).rejects.toThrow("INVALID_PRODUCT_INPUT");
    expect(writes).toHaveLength(0);
  });
});
