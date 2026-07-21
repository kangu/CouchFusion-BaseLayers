import { describe, expect, it } from "vitest";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductTypeDocument,
} from "../app/types/schema";
import {
  createSchemaAdminService,
  type SchemaAdminDocument,
  type SchemaAdminPersistence,
} from "../server/services/schema-admin-service";

const now = "2026-07-19T14:00:00.000Z";

const createPersistence = () => {
  const documents = new Map<string, SchemaAdminDocument>();
  const populatedTypeIds = new Set<string>();
  const failedFragmentReferenceLookups = new Set<string>();
  const removed: Array<{ id: string; revision: string }> = [];
  const persistence: SchemaAdminPersistence = {
    list: async (type) =>
      Array.from(documents.values()).filter((document) => document.type === type),
    get: async (id) => documents.get(id) ?? null,
    put: async (document) => {
      const revision = document._rev ? "2-updated" : "1-created";
      const saved = { ...structuredClone(document), _rev: revision };
      documents.set(document._id, saved);
      return {
        id: document._id,
        rev: revision,
      };
    },
    getFragments: async (ids) =>
      ids
        .map((id) => documents.get(`product_form_fragment:${id}`))
        .filter(
          (document): document is ProductFormFragmentDocument =>
            document?.type === "product_form_fragment",
        ),
    getDefinitions: async () =>
      Array.from(documents.values()).filter(
        (document): document is ProductFieldDefinitionDocument =>
          document.type === "product_field_definition",
      ),
    findProductTypeBySlug: async (slug) =>
      (Array.from(documents.values()).find(
        (document): document is ProductTypeDocument =>
          document.type === "product_type" && document.slug === slug,
      ) ?? null),
    findProductTypesByFragment: async (fragmentId) => {
      if (failedFragmentReferenceLookups.has(fragmentId)) {
        throw new Error("reference lookup unavailable");
      }
      return Array.from(documents.values()).filter(
        (document): document is ProductTypeDocument =>
          document.type === "product_type" &&
          document.fragmentIds.includes(fragmentId),
      );
    },
    hasProducts: async (productTypeId) => populatedTypeIds.has(productTypeId),
    remove: async (id, revision) => {
      removed.push({ id, revision });
      documents.delete(id);
    },
  };
  return {
    documents,
    persistence,
    populatedTypeIds,
    failedFragmentReferenceLookups,
    removed,
  };
};

describe("schema admin service", () => {
  it("creates deterministic field, fragment, and type documents", async () => {
    const { documents, persistence } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);

    const savedField = await service.saveFieldDefinition({
      id: "field-color",
      key: "color",
      label: "Color",
      description: "",
      helpText: "",
      rendererId: "core:select",
      valueType: "string",
      cardinality: "one",
      scope: "both",
      options: [{ label: "Red", value: "red" }],
      required: false,
      public: true,
      status: "active",
    });
    const savedFragment = await service.saveFragment({
      id: "core",
      name: "Core",
      slug: "core",
      status: "active",
      layout: {
        categories: [
          {
            id: "identity",
            title: "Identity",
            description: "",
            sections: [
              {
                id: "identity-main",
                title: "Main",
                description: "",
                placements: [
                  {
                    id: "placement-color",
                    fieldId: "field-color",
                    scope: "product",
                    width: "full",
                    visible: true,
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    const savedType = await service.saveProductType({
      id: "standard",
      name: "Standard",
      slug: "standard",
      commerceMode: "simple",
      fragmentIds: ["core"],
      localLayout: { categories: [] },
      resolvedLayout: { categories: [] },
      definitions: {},
    });

    expect(savedField._id).toBe("product_field_definition:field-color");
    expect(savedFragment._id).toBe("product_form_fragment:core");
    expect(savedType._id).toBe("product_type:standard");
    expect(savedType).toMatchObject({
      resolvedLayout: { categories: [{ id: "identity" }] },
      definitions: { "field-color": { id: "field-color" } },
    });
    expect(savedType).not.toHaveProperty("publishedVersion");
    expect(documents.size).toBe(3);
  });

  it("preserves creation metadata and revision when updating", async () => {
    const { persistence } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    const existing = (await service.saveProductType({
      id: "standard",
      name: "Standard",
      slug: "standard",
      commerceMode: "simple",
      fragmentIds: [],
      localLayout: { categories: [] },
      resolvedLayout: { categories: [] },
      definitions: {},
    })) as ProductTypeDocument;

    const updated = await service.saveProductType({
      ...existing,
      _rev: "1-created",
      name: "Standard updated",
    });

    expect(updated).toMatchObject({
      _rev: "2-updated",
      createdAt: now,
      updatedAt: now,
      name: "Standard updated",
    });
  });

  it("rejects fragment updates with a stale revision", async () => {
    const { persistence } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    const fragment = await service.saveFragment({
      id: "core",
      name: "Core",
      slug: "core",
      status: "active",
      layout: { categories: [] },
    });

    await expect(service.saveFragment({
      ...fragment,
      _rev: "stale",
      name: "Stale edit",
    })).rejects.toThrow("PRODUCT_FORM_FRAGMENT_CONFLICT: core");
  });

  it("rejects field updates with a stale revision", async () => {
    const { persistence } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    const field = await service.saveFieldDefinition({
      id: "field-color",
      key: "color",
      label: "Color",
      description: "",
      helpText: "",
      rendererId: "core:select",
      valueType: "string",
      cardinality: "one",
      scope: "both",
      options: [{ label: "Red", value: "red" }],
      required: false,
      public: true,
      status: "active",
    });
    await expect(service.saveFieldDefinition({
      ...field,
      _rev: "stale",
      label: "Stale edit",
    })).rejects.toThrow("PRODUCT_FIELD_DEFINITION_CONFLICT: field-color");
  });

  it("blocks commerce-mode changes for a populated type", async () => {
    const { persistence, populatedTypeIds } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    const existing = await service.saveProductType({
      id: "standard",
      name: "Standard",
      slug: "standard",
      commerceMode: "simple",
      fragmentIds: [],
      localLayout: { categories: [] },
      resolvedLayout: { categories: [] },
      definitions: {},
    });
    populatedTypeIds.add("standard");

    await expect(
      service.saveProductType({
        ...existing,
        _rev: "1-created",
        commerceMode: "variant",
      }),
    ).rejects.toThrow("COMMERCE_MODE_MIGRATION_REQUIRED");
  });

  it("blocks type mutation while a product creation reference is claimed", async () => {
    const { persistence } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    const existing = await service.saveProductType({
      id: "standard",
      name: "Standard",
      slug: "standard",
      commerceMode: "simple",
      fragmentIds: [],
      localLayout: { categories: [] },
      resolvedLayout: { categories: [] },
      definitions: {},
      productReferences: ["product:pending"],
    });

    await expect(service.saveProductType({
      ...existing,
      commerceMode: "variant",
    })).rejects.toThrow("COMMERCE_MODE_MIGRATION_REQUIRED");
    await expect(service.deleteProductType("standard", existing._rev!))
      .rejects.toThrow("PRODUCT_TYPE_IN_USE");
  });

  it("materializes legacy type documents and removes lifecycle fields", async () => {
    const { documents, persistence } = createPersistence();
    documents.set("product_type:legacy", {
      _id: "product_type:legacy",
      _rev: "1-legacy",
      type: "product_type",
      id: "legacy",
      name: "Legacy",
      slug: "legacy",
      commerceMode: "simple",
      fragmentIds: [],
      localLayout: { categories: [] },
      publishedVersion: 1,
      createdAt: now,
      updatedAt: now,
    } as unknown as ProductTypeDocument);
    const service = createSchemaAdminService(persistence, () => now);

    expect(await service.materializeLegacyProductTypes()).toBe(1);
    const upgraded = documents.get("product_type:legacy")!;
    expect(upgraded).toMatchObject({
      resolvedLayout: { categories: [] },
      definitions: {},
    });
    expect(upgraded).not.toHaveProperty("publishedVersion");
  });

  it("blocks deleting a referenced type", async () => {
    const { persistence, populatedTypeIds } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    await service.saveProductType({
      id: "standard",
      name: "Standard",
      slug: "standard",
      commerceMode: "simple",
      fragmentIds: [],
      localLayout: { categories: [] },
      resolvedLayout: { categories: [] },
      definitions: {},
    });
    populatedTypeIds.add("standard");

    await expect(service.deleteProductType("standard", "1-created"))
      .rejects.toThrow("PRODUCT_TYPE_IN_USE");
  });

  it("deletes an unused type with its expected revision", async () => {
    const { persistence, removed } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    await service.saveProductType({
      id: "standard",
      name: "Standard",
      slug: "standard",
      commerceMode: "simple",
      fragmentIds: [],
      localLayout: { categories: [] },
      resolvedLayout: { categories: [] },
      definitions: {},
    });

    await service.deleteProductType("standard", "1-created");

    expect(removed).toEqual([
      { id: "product_type:standard", revision: "1-created" },
    ]);
  });

  it("blocks deleting a fragment referenced by a product type", async () => {
    const { persistence } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    const fragment = await service.saveFragment({
      id: "core",
      name: "Core",
      slug: "core",
      status: "active",
      layout: { categories: [] },
    });
    await service.saveProductType({
      id: "standard",
      name: "Standard",
      slug: "standard",
      commerceMode: "simple",
      fragmentIds: ["core"],
      localLayout: { categories: [] },
      resolvedLayout: { categories: [] },
      definitions: {},
    });

    await expect(service.deleteFragment("core", fragment._rev!))
      .rejects.toThrow("PRODUCT_FORM_FRAGMENT_IN_USE: core");
  });

  it("rejects fragment deletion with a stale revision", async () => {
    const { persistence } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    await service.saveFragment({
      id: "core",
      name: "Core",
      slug: "core",
      status: "active",
      layout: { categories: [] },
    });

    await expect(service.deleteFragment("core", "stale"))
      .rejects.toThrow("PRODUCT_FORM_FRAGMENT_CONFLICT: core");
  });

  it("deletes an unreferenced fragment with its expected revision", async () => {
    const { persistence, removed } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    const fragment = await service.saveFragment({
      id: "core",
      name: "Core",
      slug: "core",
      status: "active",
      layout: { categories: [] },
    });

    await service.deleteFragment("core", fragment._rev!);

    expect(removed).toContainEqual({
      id: "product_form_fragment:core",
      revision: "1-created",
    });
  });

  it("fails closed when fragment reference lookup is unavailable", async () => {
    const { persistence, failedFragmentReferenceLookups, removed } =
      createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    const fragment = await service.saveFragment({
      id: "core",
      name: "Core",
      slug: "core",
      status: "active",
      layout: { categories: [] },
    });
    failedFragmentReferenceLookups.add("core");

    await expect(service.deleteFragment("core", fragment._rev!))
      .rejects.toThrow("reference lookup unavailable");
    expect(removed).toHaveLength(0);
  });

  it("fails closed when product references cannot be checked", async () => {
    const { persistence } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    const type = await service.saveProductType({
      id: "standard", name: "Standard", slug: "standard", commerceMode: "simple",
      fragmentIds: [], localLayout: { categories: [] }, resolvedLayout: { categories: [] }, definitions: {},
    });
    persistence.hasProducts = async () => { throw new Error("product reference lookup unavailable"); };
    await expect(service.deleteProductType("standard", type._rev!))
      .rejects.toThrow("product reference lookup unavailable");
  });

  it("lists only the requested schema entity kind", async () => {
    const { persistence } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    await service.saveFieldDefinition({
      id: "field-name",
      key: "name",
      label: "Name",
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
    });

    const fields = (await service.listFieldDefinitions()) as ProductFieldDefinitionDocument[];
    const fragments = (await service.listFragments()) as ProductFormFragmentDocument[];

    expect(fields).toHaveLength(1);
    expect(fragments).toHaveLength(0);
  });
});
