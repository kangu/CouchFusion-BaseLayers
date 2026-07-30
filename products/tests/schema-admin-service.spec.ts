import { describe, expect, it } from "vitest";
import type { ProductTypeDocument } from "../app/types/schema";
import {
  createProductTypeAdminService,
  type ProductTypeAdminPersistence,
} from "../server/services/product-type-admin-service";
import {
  embeddedField,
  embeddedForm,
  embeddedProductType,
} from "./fixtures/product-type";

const now = "2026-07-24T14:00:00.000Z";

const createPersistence = () => {
  const documents = new Map<string, unknown>();
  const populatedTypeIds = new Set<string>();
  const removed: Array<{ id: string; revision: string }> = [];
  const persistence: ProductTypeAdminPersistence = {
    listProductTypes: async () => Array.from(documents.values()),
    get: async (id) => documents.get(id) ?? null,
    put: async (document) => {
      const revision = document._rev ? "2-updated" : "1-created";
      documents.set(document._id, { ...structuredClone(document), _rev: revision });
      return { id: document._id, rev: revision, ok: true };
    },
    findProductTypeBySlug: async (slug) =>
      (Array.from(documents.values()).find(
        (document): document is ProductTypeDocument =>
          Boolean(
            document &&
              typeof document === "object" &&
              (document as ProductTypeDocument).type === "product_type" &&
              (document as ProductTypeDocument).slug === slug &&
              (document as ProductTypeDocument).form,
          ),
      ) ?? null),
    hasProducts: async (id) => populatedTypeIds.has(id),
    remove: async (id, revision) => {
      removed.push({ id, revision });
      documents.delete(id);
    },
  };
  return { documents, persistence, populatedTypeIds, removed };
};

const unsavedType = () => {
  const {
    _id: _id,
    _rev: _rev,
    type: _type,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    ...input
  } = embeddedProductType({
    id: "standard",
    name: " Standard ",
    slug: " standard ",
    form: embeddedForm([embeddedField("name")]),
  });
  return input;
};

describe("Product Type admin service", () => {
  it("saves one embedded Product Type without external schema documents", async () => {
    const { documents, persistence } = createPersistence();
    const service = createProductTypeAdminService(persistence, () => now);

    const saved = await service.saveProductType(unsavedType());

    expect(saved).toMatchObject({
      _id: "product_type:standard",
      _rev: "1-created",
      type: "product_type",
      name: "Standard",
      slug: "standard",
      form: embeddedForm([embeddedField("name")]),
    });
    expect(documents.size).toBe(1);
  });

  it("preserves creation metadata and revision when updating", async () => {
    const { persistence } = createPersistence();
    const service = createProductTypeAdminService(persistence, () => now);
    const existing = await service.saveProductType(unsavedType());

    const updated = await service.saveProductType({
      ...existing,
      name: "Updated",
    });

    expect(updated).toMatchObject({
      _rev: "2-updated",
      createdAt: now,
      updatedAt: now,
      name: "Updated",
    });
  });

  it("rejects stale revisions and duplicate slugs", async () => {
    const { persistence } = createPersistence();
    const service = createProductTypeAdminService(persistence, () => now);
    const existing = await service.saveProductType(unsavedType());

    await expect(
      service.saveProductType({ ...existing, _rev: "stale" }),
    ).rejects.toThrow("PRODUCT_TYPE_CONFLICT: standard");

    await service.saveProductType({
      ...unsavedType(),
      id: "other",
      slug: "other",
    });
    await expect(
      service.saveProductType({
        ...unsavedType(),
        id: "third",
        slug: "other",
      }),
    ).rejects.toThrow("PRODUCT_TYPE_SLUG_CONFLICT: other");
  });

  it("blocks commerce-mode changes and deletion for populated types", async () => {
    const { persistence, populatedTypeIds } = createPersistence();
    const service = createProductTypeAdminService(persistence, () => now);
    const existing = await service.saveProductType(unsavedType());
    populatedTypeIds.add("standard");

    await expect(
      service.saveProductType({
        ...existing,
        commerceMode: "variant",
      }),
    ).rejects.toThrow("COMMERCE_MODE_MIGRATION_REQUIRED: standard");
    await expect(
      service.deleteProductType("standard", existing._rev!),
    ).rejects.toThrow("PRODUCT_TYPE_IN_USE: standard");
  });

  it("blocks commerce-mode changes and deletion while references are claimed", async () => {
    const { persistence } = createPersistence();
    const service = createProductTypeAdminService(persistence, () => now);
    const existing = await service.saveProductType({
      ...unsavedType(),
      productReferences: ["product:pending"],
    });

    await expect(
      service.saveProductType({
        ...existing,
        commerceMode: "variant",
      }),
    ).rejects.toThrow("COMMERCE_MODE_MIGRATION_REQUIRED: standard");
    await expect(
      service.deleteProductType("standard", existing._rev!),
    ).rejects.toThrow("PRODUCT_TYPE_IN_USE: standard");
  });

  it("deletes unused types with the expected revision", async () => {
    const { persistence, removed } = createPersistence();
    const service = createProductTypeAdminService(persistence, () => now);
    const saved = await service.saveProductType(unsavedType());

    await service.deleteProductType("standard", saved._rev!);

    expect(removed).toEqual([
      { id: "product_type:standard", revision: "1-created" },
    ]);
  });

  it("ignores old-shape Product Types when listing", async () => {
    const { documents, persistence } = createPersistence();
    documents.set("product_type:default", embeddedProductType());
    documents.set("product_type:old", {
      _id: "product_type:old",
      type: "product_type",
      id: "old",
      name: "Old",
      slug: "old",
      commerceMode: "simple",
      form: { categories: [] },
      createdAt: now,
      updatedAt: now,
    });
    const service = createProductTypeAdminService(persistence, () => now);

    await expect(service.listProductTypes()).resolves.toEqual([
      embeddedProductType(),
    ]);
  });

  it("reserves IDs owned by unsupported Product Type documents", async () => {
    const { documents, persistence } = createPersistence();
    const oldDocument = {
      _id: "product_type:standard",
      _rev: "4-old",
      type: "product_type",
      id: "standard",
      name: "Old standard",
      slug: "standard",
      commerceMode: "simple",
      form: { categories: [] },
      createdAt: now,
      updatedAt: now,
    };
    documents.set(oldDocument._id, oldDocument);
    const service = createProductTypeAdminService(persistence, () => now);

    await expect(service.saveProductType(unsavedType())).rejects.toThrow(
      "PRODUCT_TYPE_ID_CONFLICT: standard",
    );
    expect(documents.get(oldDocument._id)).toEqual(oldDocument);
  });
});
