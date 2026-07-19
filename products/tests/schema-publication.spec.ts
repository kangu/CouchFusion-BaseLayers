import { describe, expect, it } from "vitest";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductSchemaVersionDocument,
  ProductTypeDocument,
} from "../app/types/schema";
import {
  createSchemaService,
  type SchemaPersistence,
} from "../server/services/schema-service";

const now = "2026-07-19T12:00:00.000Z";

const productType: ProductTypeDocument = {
  _id: "product_type:standard",
  _rev: "2-current",
  type: "product_type",
  id: "standard",
  name: "Standard",
  slug: "standard",
  status: "draft",
  commerceMode: "simple",
  fragmentIds: ["core"],
  localLayout: { categories: [] },
  publishedVersion: null,
  createdAt: now,
  updatedAt: now,
};

const fragment: ProductFormFragmentDocument = {
  _id: "product_form_fragment:core",
  type: "product_form_fragment",
  id: "core",
  name: "Core",
  slug: "core",
  status: "active",
  layout: {
    categories: [
      {
        id: "core",
        title: "Core",
        description: "",
        sections: [
          {
            id: "identity",
            title: "Identity",
            description: "",
            placements: [
              {
                id: "placement-name",
                fieldId: "field-name",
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
  createdAt: now,
  updatedAt: now,
};

const field: ProductFieldDefinitionDocument = {
  _id: "product_field_definition:field-name",
  type: "product_field_definition",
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
  createdAt: now,
  updatedAt: now,
};

const createPersistence = () => {
  const writes: Array<ProductSchemaVersionDocument | ProductTypeDocument> = [];
  const persistence: SchemaPersistence = {
    getProductType: async () => structuredClone(productType),
    getFragments: async () => [structuredClone(fragment)],
    getDefinitions: async () => [structuredClone(field)],
    getNextSchemaVersion: async () => 1,
    getPublishedSchema: async () => null,
    hasProducts: async () => false,
    putSchemaVersion: async (document) => {
      writes.push(structuredClone(document));
      return { id: document._id, rev: "1-version" };
    },
    putProductType: async (document) => {
      writes.push(structuredClone(document));
      return { id: document._id, rev: "3-published" };
    },
  };
  return { persistence, writes };
};

describe("schema publication", () => {
  it("writes an immutable snapshot before updating the type pointer", async () => {
    const { persistence, writes } = createPersistence();
    const service = createSchemaService(persistence, {
      availableRendererIds: ["core:text"],
      now: () => now,
    });

    const published = await service.publishProductSchema(
      "standard",
      "2-current",
      "radu",
    );

    expect(writes.map((document) => document.type)).toEqual([
      "product_schema_version",
      "product_type",
    ]);
    expect(published).toMatchObject({
      _id: "product_schema_version:standard:1",
      productTypeId: "standard",
      version: 1,
      publishedBy: "radu",
      publishedAt: now,
    });
    expect(writes[1]).toMatchObject({
      type: "product_type",
      publishedVersion: 1,
      status: "active",
    });
  });

  it("rejects a stale draft revision before writing", async () => {
    const { persistence, writes } = createPersistence();
    const service = createSchemaService(persistence, {
      availableRendererIds: ["core:text"],
      now: () => now,
    });

    await expect(
      service.publishProductSchema("standard", "1-stale", "radu"),
    ).rejects.toThrow("SCHEMA_CONFLICT");
    expect(writes).toHaveLength(0);
  });

  it("rejects changing commerce mode after products exist", async () => {
    const { persistence, writes } = createPersistence();
    persistence.getProductType = async () => ({
      ...structuredClone(productType),
      commerceMode: "variant",
      publishedVersion: 1,
    });
    persistence.getPublishedSchema = async () => ({
      _id: "product_schema_version:standard:1",
      type: "product_schema_version",
      productTypeId: "standard",
      version: 1,
      commerceMode: "simple",
      layout: { categories: [] },
      definitions: {},
      publishedBy: "radu",
      publishedAt: now,
    });
    persistence.hasProducts = async () => true;
    const service = createSchemaService(persistence, {
      availableRendererIds: ["core:text"],
      now: () => now,
    });

    await expect(
      service.publishProductSchema("standard", "2-current", "radu"),
    ).rejects.toThrow("COMMERCE_MODE_MIGRATION_REQUIRED");
    expect(writes).toHaveLength(0);
  });
});
