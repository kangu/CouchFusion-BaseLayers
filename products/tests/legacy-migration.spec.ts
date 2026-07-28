import { describe, expect, it } from "vitest";
import type { ProductMigrationDocument } from "../app/types/products";
import {
  createMigrationService,
  type MigrationCatalogDocument,
  type MigrationPersistence,
} from "../server/services/migration-service";
import { legacyOrdersProducts } from "./fixtures/legacy-orders-products";
import {
  createLegacyCatalogScaffold,
  mapLegacyOrdersProduct,
} from "../app/utils/legacy-orders-mapping";

const now = "2026-07-19T22:00:00.000Z";

const createPersistence = () => {
  const catalog = new Map<string, MigrationCatalogDocument>();
  const migrations = new Map<string, ProductMigrationDocument>();
  let sourceRevision = "12-source";
  let writes = 0;
  const persistence: MigrationPersistence = {
    listLegacyProducts: async () => ({
      documents: structuredClone(legacyOrdersProducts),
      sourceRevision,
    }),
    getMigration: async (id) => migrations.get(id) ?? null,
    putMigration: async (document) => {
      const existing = migrations.get(document._id)
      if (existing && existing._rev !== document._rev) throw new Error("conflict")
      const revision = `${Number.parseInt(existing?._rev ?? "0", 10) + 1}-migration`
      const saved = { ...structuredClone(document), _rev: revision }
      migrations.set(document._id, saved)
      return saved
    },
    hasDocument: async (id) => catalog.has(id),
    getCatalogDocument: async (id) => catalog.get(id) ?? null,
    putDocuments: async (documents) => {
      writes += 1;
      for (const document of documents) catalog.set(document._id, structuredClone(document));
    },
  };
  return {
    catalog,
    migrations,
    persistence,
    setSourceRevision: (value: string) => { sourceRevision = value; },
    get writes() { return writes; },
  };
};

describe("legacy orders product migration", () => {
  it("creates one embedded Product Type without schema support documents", () => {
    const scaffold = createLegacyCatalogScaffold("kids-store", now);
    const productType = scaffold.find((document) => document.type === "product_type");

    expect(scaffold).toHaveLength(1);
    expect(productType).toMatchObject({
      form: {
        sections: expect.arrayContaining([
          expect.objectContaining({
            fields: expect.arrayContaining([
              expect.objectContaining({
                id: "legacy-kids-store-description",
                fieldType: "textarea",
              }),
            ]),
          }),
        ]),
      },
    });
    expect(productType?.form).not.toHaveProperty("categories");
    for (const section of productType?.form.sections ?? []) {
      expect(section).not.toHaveProperty("description");
    }

    const mapped = mapLegacyOrdersProduct(
      "kids-store",
      legacyOrdersProducts[0]!,
      "bracelet",
      now,
    );
    expect(mapped.product).not.toHaveProperty("schemaVersion");
  });

  it("creates an app schema and one simple aggregate per legacy product", async () => {
    const state = createPersistence();
    const service = createMigrationService(state.persistence, () => now);
    const dryRun = await service.dryRunLegacyMigration({
      appSlug: "kids-store",
      sourceDatabase: "kids-store-orders",
    });
    const report = await service.executeLegacyMigration(dryRun.jobId);

    expect(report.createdByType).toMatchObject({
      product_type: 1,
      product: 2,
      product_sku: 2,
      product_inventory: 2,
    });
    expect(report.createdByType).not.toHaveProperty("product_field_definition");
    expect(report.createdByType).not.toHaveProperty("product_form_fragment");
    expect(report.stockParity).toBe(true);
    expect(state.catalog.get("product_type:legacy-kids-store")).toMatchObject({
      form: { sections: expect.any(Array) },
      productReferences: [
        "product:legacy:product%3Abracelet-old",
        "product:legacy:product%3Abracelet-archived",
      ],
    });
    expect(state.catalog.get("product:legacy:product%3Abracelet-old")).toMatchObject({
      status: "active",
      commerceMode: "simple",
      legacyAliases: ["product:bracelet-old", "bracelet"],
    });
    expect(
      state.catalog.get("product:legacy:product%3Abracelet-archived"),
    ).toMatchObject({ status: "archived", slug: "bracelet-2" });
  });

  it("refreshes an existing embedded legacy type scaffold on rerun", async () => {
    const state = createPersistence();
    const [existing] = createLegacyCatalogScaffold("kids-store", now, []);
    state.catalog.set("product_type:legacy-kids-store", {
      ...existing!,
      _rev: "1-old",
    });
    const service = createMigrationService(state.persistence, () => now);
    const dryRun = await service.dryRunLegacyMigration({
      appSlug: "kids-store",
      sourceDatabase: "kids-store-orders",
    });

    await service.executeLegacyMigration(dryRun.jobId);

    const productType = state.catalog.get("product_type:legacy-kids-store")!;
    expect(productType).toMatchObject({
      form: { sections: expect.any(Array) },
      productReferences: expect.arrayContaining([
        "product:legacy:product%3Abracelet-old",
      ]),
    });
  });

  it("is idempotent when rerun", async () => {
    const state = createPersistence();
    const service = createMigrationService(state.persistence, () => now);
    const first = await service.dryRunLegacyMigration({
      appSlug: "kids-store",
      sourceDatabase: "kids-store-orders",
    });
    await service.executeLegacyMigration(first.jobId);
    const second = await service.dryRunLegacyMigration({
      appSlug: "kids-store",
      sourceDatabase: "kids-store-orders",
    });
    const report = await service.executeLegacyMigration(second.jobId);

    expect(report.created).toBe(0);
    expect(report.skipped).toBeGreaterThan(0);
  });

  it("requires another dry run when the source signature changes", async () => {
    const state = createPersistence();
    const service = createMigrationService(state.persistence, () => now);
    const dryRun = await service.dryRunLegacyMigration({
      appSlug: "kids-store",
      sourceDatabase: "kids-store-orders",
    });
    state.setSourceRevision("13-changed");

    await expect(service.executeLegacyMigration(dryRun.jobId)).rejects.toThrow(
      "MIGRATION_SOURCE_CHANGED",
    );
    expect(state.catalog.size).toBe(0);
  });

  it("resumes after a bounded batch failure without duplicating documents", async () => {
    const state = createPersistence();
    let shouldFail = true;
    const basePut = state.persistence.putDocuments;
    state.persistence.putDocuments = async (documents) => {
      if (shouldFail && documents.some((document) => document.type === "product")) {
        shouldFail = false;
        throw new Error("temporary write failure");
      }
      await basePut(documents);
    };
    const service = createMigrationService(state.persistence, () => now, {
      batchSize: 1,
    });
    const dryRun = await service.dryRunLegacyMigration({
      appSlug: "kids-store",
      sourceDatabase: "kids-store-orders",
    });

    await expect(service.executeLegacyMigration(dryRun.jobId)).rejects.toThrow(
      "temporary write failure",
    );
    const report = await service.executeLegacyMigration(dryRun.jobId);
    expect(report.stockParity).toBe(true);
    expect(
      Array.from(state.catalog.values()).filter((document) => document.type === "product"),
    ).toHaveLength(2);
  });
});
