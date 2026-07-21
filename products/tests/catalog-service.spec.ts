import { describe, expect, it } from "vitest";
import type {
  ProductDocument,
  ProductInventoryDocument,
  ProductSkuDocument,
} from "../app/types/products";
import type { CouchDBBulkDocsResponse } from "#database/utils/couchdb";
import type { ProductTypeDocument } from "../app/types/schema";
import {
  createCatalogService,
  type CatalogPersistence,
  type SaveProductInput,
} from "../server/services/catalog-service";
import { createInventoryService, type InventoryPersistence } from "../server/services/inventory-service";
import type { ProductStockReservationDocument } from "../app/types/products";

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
  const inventory = new Map<string, ProductInventoryDocument>();
  const writes: Array<ProductDocument | ProductSkuDocument | ProductInventoryDocument> = [];
  const claims: string[] = [];
  const persistence: CatalogPersistence = {
    getProduct: async (id) => products.get(id) ?? null,
    getSkus: async (productId) =>
      Array.from(skus.values()).filter((sku) => sku.productId === productId),
    getProductType: async () => structuredClone(productType),
    getInventory: async (skuId) => inventory.get(`product_inventory:${skuId}`) ?? null,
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
      const results: CouchDBBulkDocsResponse[] = [];
      for (const [index, document] of documents.entries()) {
        const saved = { ...document, _rev: `${((Number(document._rev?.split("-")[0]) || 0) + 1)}-saved-${index}` };
        if (saved.type === "product") products.set(saved._id, saved);
        else if (saved.type === "product_sku") skus.set(saved._id, saved);
        else inventory.set(saved._id, saved);
        results.push({ id: saved._id, ok: true, rev: saved._rev });
      }
      return results;
    },
    listProducts: async () => ({
      items: Array.from(products.values()),
      nextCursor: null,
    }),
  };
  return { persistence, products, skus, inventory, writes, claims };
};

describe("catalog service", () => {
  it("validates against the current type and writes a simple aggregate", async () => {
    const { persistence, writes, claims } = createPersistence();
    const service = createCatalogService(persistence, () => now);

    const aggregate = await service.saveProduct(input(), undefined, "radu");

    expect(writes.map((document) => document.type)).toEqual([
      "product",
      "product_sku",
      "product_inventory",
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
    expect(aggregate.product._rev).toBe("1-saved-0");
    expect(aggregate.skus[0]?._rev).toBe("1-saved-1");
  });

  it("creates zero-stock inventory for every new SKU and returns fresh revisions", async () => {
    const { persistence, inventory } = createPersistence();
    const saved = await createCatalogService(persistence, () => now)
      .saveProduct(input(), undefined, "radu");
    expect(inventory.get("product_inventory:product_sku:bracelet:default")).toMatchObject({
      skuId: "product_sku:bracelet:default", available: 0, reserved: 0, _rev: "1-saved-2",
    });
    expect(saved.inventory).toHaveLength(1);
  });

  it.each(["simple", "variant"] as const)("supports stock setup and checkout reservation for a new %s product", async (mode) => {
    const { persistence, inventory } = createPersistence();
    persistence.getProductType = async () => ({ ...structuredClone(productType), commerceMode: mode });
    const productInput = mode === "simple" ? input() : input({
      commerceMode: "variant", simpleSku: undefined,
      skus: [{ id: "one", code: "ONE", name: "One", status: "active", price: 10, currency: "RON", isDefault: true, values: {} }],
    });
    const aggregate = await createCatalogService(persistence, () => now).saveProduct(productInput, undefined, "radu");
    const skuId = aggregate.skus[0]!._id;
    const reservations = new Map<string, ProductStockReservationDocument>();
    let writes = 1;
    const inventoryPersistence: InventoryPersistence = {
      getInventory: async (id) => inventory.get(`product_inventory:${id}`) ?? null,
      putInventory: async (document) => {
        const saved = { ...document, _rev: `${++writes}-inventory` };
        inventory.set(document._id, saved);
        return saved;
      },
      getReservation: async (id) => reservations.get(id) ?? null,
      putReservation: async (document) => {
        const saved = { ...document, _rev: `${(Number(document._rev?.split("-")[0]) || 0) + 1}-reservation` };
        reservations.set(document._id, saved);
        return saved;
      },
      listPendingExpired: async () => [],
    };
    const stock = createInventoryService(inventoryPersistence, () => now);
    const current = await stock.getInventory(skuId);
    await stock.setInventory(skuId, 5, current?._rev);
    await stock.reserveStock({ idempotencyKey: `checkout-${mode}`, items: [{ skuId, quantity: 2 }], expiresAt: "2026-07-20T00:00:00.000Z" });
    expect(await stock.getInventory(skuId)).toMatchObject({ available: 3, reserved: 2 });
  });

  it("archives omitted persisted variants and excludes them from admin and public reads", async () => {
    const { persistence, products, skus } = createPersistence();
    products.set("product:bracelet", { ...input() as any, _id: "product:bracelet", _rev: "1-product", type: "product", createdAt: now, updatedAt: now, commerceMode: "variant" });
    skus.set("product_sku:bracelet:keep", { _id: "product_sku:bracelet:keep", _rev: "1-keep", type: "product_sku", productId: "product:bracelet", code: "KEEP", name: "Keep", status: "active", price: 1, currency: "RON", isDefault: true, values: {}, createdAt: now, updatedAt: now });
    skus.set("product_sku:bracelet:remove", { _id: "product_sku:bracelet:remove", _rev: "1-remove", type: "product_sku", productId: "product:bracelet", code: "REMOVE", name: "Remove", status: "active", price: 1, currency: "RON", isDefault: false, values: {}, createdAt: now, updatedAt: now });
    persistence.getProductType = async () => ({ ...structuredClone(productType), commerceMode: "variant" });
    const service = createCatalogService(persistence, () => now);
    await service.saveProduct(input({ commerceMode: "variant", simpleSku: undefined, skus: [{ id: "keep", code: "KEEP", name: "Keep", status: "active", price: 1, currency: "RON", isDefault: true, values: {} }] }), "1-product", "radu");
    expect(skus.get("product_sku:bracelet:remove")?.status).toBe("archived");
    expect((await service.getProductAggregate("bracelet"))?.skus.map((sku) => sku.code)).toEqual(["KEEP"]);
    expect((await service.getPublicProductBySlug("bracelet"))?.skus.map((sku) => sku.code)).toEqual(["KEEP"]);
  });

  it("combines active status and product type filtering before pagination", async () => {
    const { persistence } = createPersistence();
    let received: any;
    persistence.listProducts = async (query) => { received = query; return { items: [], nextCursor: null }; };
    await createCatalogService(persistence).listPublicProducts({ limit: 10, productTypeId: "standard" });
    expect(received).toMatchObject({ status: "active", productTypeId: "standard" });
  });

  it("recovers partial bulk success internally without client revision injection", async () => {
    const { persistence, products, skus, inventory } = createPersistence();
    let attempt = 0;
    persistence.putDocuments = async (documents) => {
      attempt += 1;
      if (attempt === 1) {
        products.set(documents[0]!._id, { ...(documents[0] as ProductDocument), _rev: "1-product" });
        skus.set(documents[1]!._id, { ...(documents[1] as ProductSkuDocument), _rev: "1-sku" });
        return documents.map((document, index) => index < 2
          ? { id: document._id, ok: true, rev: index === 0 ? "1-product" : "1-sku" }
          : { id: document._id, error: "conflict", reason: "simulated" });
      }
      return documents.map((document, index) => {
        if (document.type === "product_inventory") inventory.set(document._id, { ...document, _rev: `1-retry-${index}` });
        return { id: document._id, ok: true, rev: `1-retry-${index}` };
      });
    };
    await expect(createCatalogService(persistence, () => now).saveProduct(input(), undefined, "radu"))
      .resolves.toMatchObject({ product: { _rev: "1-product" }, skus: [{ _rev: "1-sku" }] });
    expect(attempt).toBe(2);
    expect(inventory.has("product_inventory:product_sku:bracelet:default")).toBe(true);
  });

  it("releases a new type claim when inventory lookup fails before any product write", async () => {
    const { persistence } = createPersistence();
    const released: string[] = [];
    persistence.getInventory = async () => { throw new Error("inventory lookup unavailable"); };
    persistence.releaseProductTypeClaim = async (_type, id) => { released.push(id); };
    await expect(createCatalogService(persistence).saveProduct(input(), undefined, "radu"))
      .rejects.toThrow("inventory lookup unavailable");
    expect(released).toEqual(["product:bracelet"]);
  });

  it("loads inventory documents with the editable admin aggregate", async () => {
    const { persistence, products, skus, inventory } = createPersistence();
    products.set("product:bracelet", { _id: "product:bracelet", _rev: "1-p", type: "product", productTypeId: "standard", commerceMode: "simple", name: "Bracelet", slug: "bracelet", status: "active", categoryIds: [], values: {}, createdAt: now, updatedAt: now });
    skus.set("product_sku:bracelet:default", { _id: "product_sku:bracelet:default", _rev: "1-s", type: "product_sku", productId: "product:bracelet", code: "B", name: "Bracelet", status: "active", price: 1, currency: "RON", isDefault: true, values: {}, createdAt: now, updatedAt: now });
    inventory.set("product_inventory:product_sku:bracelet:default", { _id: "product_inventory:product_sku:bracelet:default", _rev: "2-i", type: "product_inventory", skuId: "product_sku:bracelet:default", available: 7, reserved: 2, updatedAt: now });
    expect(await createCatalogService(persistence).getProductAggregate("bracelet"))
      .toMatchObject({ inventory: [{ skuId: "product_sku:bracelet:default", available: 7, reserved: 2, _rev: "2-i" }] });
  });

  it("recovers a partial variant SKU plus inventory save inside one call", async () => {
    const { persistence, products, skus, inventory } = createPersistence();
    products.set("product:bracelet", { _id: "product:bracelet", _rev: "1-p", type: "product", productTypeId: "standard", commerceMode: "variant", name: "Bracelet", slug: "bracelet", status: "active", categoryIds: [], values: {}, createdAt: now, updatedAt: now });
    persistence.getProductType = async () => ({ ...structuredClone(productType), commerceMode: "variant" });
    let attempts = 0;
    persistence.putDocuments = async (documents) => {
      attempts += 1;
      return documents.map((document, index) => {
        if (attempts === 1 && document.type === "product_sku") skus.set(document._id, { ...document, _rev: "1-sku" });
        if (attempts === 2 && document.type === "product_inventory") inventory.set(document._id, { ...document, _rev: "1-stock" });
        return attempts === 1 && index === documents.length - 1
          ? { id: document._id, error: "conflict", reason: "simulated" }
          : { id: document._id, ok: true, rev: document.type === "product_sku" ? "1-sku" : "1-stock" };
      });
    };
    await expect(createCatalogService(persistence).saveProductSku("bracelet", { id: "blue", code: "BLUE", name: "Blue", status: "active", price: 2, currency: "RON", values: {} }, undefined, "radu"))
      .resolves.toMatchObject({ _rev: "1-sku" });
    expect(attempts).toBe(2);
    expect(inventory.has("product_inventory:product_sku:bracelet:blue")).toBe(true);
  });

  it("inspects and recovers every partial archive result", async () => {
    const { persistence, products, skus } = createPersistence();
    products.set("product:bracelet", { _id: "product:bracelet", _rev: "1-p", type: "product", productTypeId: "standard", commerceMode: "simple", name: "Bracelet", slug: "bracelet", status: "active", categoryIds: [], values: {}, createdAt: now, updatedAt: now });
    skus.set("product_sku:bracelet:default", { _id: "product_sku:bracelet:default", _rev: "1-s", type: "product_sku", productId: "product:bracelet", code: "B", name: "Bracelet", status: "active", price: 1, currency: "RON", isDefault: true, values: {}, createdAt: now, updatedAt: now });
    let attempts = 0;
    persistence.putDocuments = async (documents) => {
      attempts += 1;
      return documents.map((document, index) => attempts === 1 && index === 1
        ? { id: document._id, error: "conflict", reason: "simulated" }
        : { id: document._id, ok: true, rev: `2-${document.type}` });
    };
    const archived = await createCatalogService(persistence).archiveProduct("bracelet", "1-p", "radu");
    expect(attempts).toBe(2);
    expect(archived).toMatchObject({ product: { _rev: "2-product", status: "archived" }, skus: [{ _rev: "2-product_sku", status: "archived" }] });
  });

  it("claims the type before creating a product", async () => {
    const { persistence } = createPersistence();
    const events: string[] = [];
    persistence.claimProductType = async (type, productId) => {
      events.push(`claim:${productId}`);
      return { ...type, _rev: "2-claimed", productReferences: [productId] };
    };
    persistence.putDocuments = async (documents) => {
      events.push("write-product");
      return documents.map((document, index) => ({ id: document._id, ok: true, rev: `1-${index}` }));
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
    }), undefined, "radu")).rejects.toMatchObject({
      code: "PRODUCT_VALIDATION_FAILED",
      issues: [expect.objectContaining({ fieldId: "status" })],
    });
    expect(writes).toHaveLength(0);
  });

  it("returns field-addressable issues for duplicate variant IDs and codes", async () => {
    const { persistence } = createPersistence();
    persistence.getProductType = async () => ({ ...structuredClone(productType), commerceMode: "variant" });
    const duplicate = { id: "same", code: "SAME", name: "Same", status: "active" as const, price: 1, currency: "RON", values: {} };
    await expect(createCatalogService(persistence).saveProduct(input({ commerceMode: "variant", simpleSku: undefined, skus: [duplicate, { ...duplicate }] }), undefined, "radu"))
      .rejects.toMatchObject({ code: "PRODUCT_VALIDATION_FAILED", issues: expect.arrayContaining([
        expect.objectContaining({ fieldId: "skus.1.id" }),
        expect.objectContaining({ fieldId: "skus.1.code" }),
      ]) });
  });

  it("returns a field-addressable issue when standalone SKU creation omits its ID", async () => {
    const { persistence, products } = createPersistence();
    products.set("product:bracelet", { _id: "product:bracelet", _rev: "1-p", type: "product", productTypeId: "standard", commerceMode: "variant", name: "Bracelet", slug: "bracelet", status: "active", categoryIds: [], values: {}, createdAt: now, updatedAt: now });
    persistence.getProductType = async () => ({ ...structuredClone(productType), commerceMode: "variant" });
    await expect(createCatalogService(persistence).saveProductSku("bracelet", { id: " ", code: "BLUE", name: "Blue", status: "active", price: 1, currency: "RON", values: {} }, undefined, "radu"))
      .rejects.toMatchObject({ code: "PRODUCT_VALIDATION_FAILED", issues: [{ fieldId: "sku.id", code: "INVALID_STRUCTURE", message: expect.stringContaining("ID") }] });
  });

  it("bounds unknown bulk outcomes and returns a stable recovery error", async () => {
    const { persistence } = createPersistence();
    let attempts = 0;
    persistence.putDocuments = async () => { attempts += 1; throw new Error("transport outcome unknown"); };
    await expect(createCatalogService(persistence).saveProduct(input(), undefined, "radu"))
      .rejects.toThrow("CATALOG_WRITE_RECOVERY_REQUIRED");
    expect(attempts).toBe(3);
  });
});
