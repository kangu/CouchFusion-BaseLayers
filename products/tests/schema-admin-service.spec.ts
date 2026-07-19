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
  const persistence: SchemaAdminPersistence = {
    list: async (type) =>
      Array.from(documents.values()).filter((document) => document.type === type),
    get: async (id) => documents.get(id) ?? null,
    put: async (document) => {
      documents.set(document._id, structuredClone(document));
      return { id: document._id, rev: document._rev ? "2-updated" : "1-created" };
    },
  };
  return { documents, persistence };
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
      layout: { categories: [] },
    });
    const savedType = await service.saveProductType({
      id: "standard",
      name: "Standard",
      slug: "standard",
      status: "draft",
      commerceMode: "simple",
      fragmentIds: ["core"],
      localLayout: { categories: [] },
      publishedVersion: null,
    });

    expect(savedField._id).toBe("product_field_definition:field-color");
    expect(savedFragment._id).toBe("product_form_fragment:core");
    expect(savedType._id).toBe("product_type:standard");
    expect(documents.size).toBe(3);
  });

  it("preserves creation metadata and revision when updating", async () => {
    const { persistence } = createPersistence();
    const service = createSchemaAdminService(persistence, () => now);
    const existing = (await service.saveProductType({
      id: "standard",
      name: "Standard",
      slug: "standard",
      status: "draft",
      commerceMode: "simple",
      fragmentIds: [],
      localLayout: { categories: [] },
      publishedVersion: null,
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
