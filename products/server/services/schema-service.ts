import {
  getDocument,
  getView,
  putDocument,
  type CouchDBResponse,
} from "#database/utils/couchdb";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductSchemaVersionDocument,
  ProductTypeDocument,
} from "#products/app/types/schema";
import { resolveProductSchema } from "#products/app/utils/schema-resolution";
import { bundledProductRendererIds } from "#products/app/utils/renderer-ids";
import { getProductsDatabaseName } from "#products/server/utils/database";

export interface SchemaWriteResult {
  id?: string;
  rev?: string;
  ok?: boolean;
}

export interface SchemaPersistence {
  getProductType(id: string): Promise<ProductTypeDocument | null>;
  getFragments(ids: string[]): Promise<ProductFormFragmentDocument[]>;
  getDefinitions(): Promise<ProductFieldDefinitionDocument[]>;
  getNextSchemaVersion(productTypeId: string): Promise<number>;
  getPublishedSchema(
    productTypeId: string,
    version: number,
  ): Promise<ProductSchemaVersionDocument | null>;
  hasProducts(productTypeId: string): Promise<boolean>;
  putSchemaVersion(
    document: ProductSchemaVersionDocument,
  ): Promise<SchemaWriteResult>;
  putProductType(document: ProductTypeDocument): Promise<SchemaWriteResult>;
}

interface SchemaServiceOptions {
  availableRendererIds?: string[];
  now?: () => string;
}

const isFieldDefinition = (
  value: unknown,
): value is ProductFieldDefinitionDocument =>
  Boolean(
    value &&
      typeof value === "object" &&
      (value as { type?: unknown }).type === "product_field_definition",
  );

const couchSchemaPersistence: SchemaPersistence = {
  getProductType: async (id) =>
    getDocument<ProductTypeDocument>(
      getProductsDatabaseName(),
      `product_type:${id}`,
    ),
  getFragments: async (ids) => {
    const documents = await Promise.all(
      ids.map((id) =>
        getDocument<ProductFormFragmentDocument>(
          getProductsDatabaseName(),
          `product_form_fragment:${id}`,
        ),
      ),
    );
    return documents.filter(
      (document): document is ProductFormFragmentDocument => Boolean(document),
    );
  },
  getDefinitions: async () => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "schema_entities_by_type",
      {
        startkey: ["product_field_definition"],
        endkey: ["product_field_definition", {}],
        include_docs: true,
      },
    );
    return (response?.rows ?? [])
      .map((row) => row.doc)
      .filter(isFieldDefinition);
  },
  getNextSchemaVersion: async (productTypeId) => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "schema_versions_by_product_type",
      {
        startkey: [productTypeId, {}],
        endkey: [productTypeId],
        descending: true,
        limit: 1,
      },
    );
    const latest = response?.rows?.[0]?.key?.[1];
    return typeof latest === "number" ? latest + 1 : 1;
  },
  getPublishedSchema: async (productTypeId, version) =>
    getDocument<ProductSchemaVersionDocument>(
      getProductsDatabaseName(),
      `product_schema_version:${productTypeId}:${version}`,
    ),
  hasProducts: async (productTypeId) => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "products_by_type",
      {
        startkey: [productTypeId],
        endkey: [productTypeId, {}],
        limit: 1,
      },
    );
    return Boolean(response?.rows?.length);
  },
  putSchemaVersion: async (document) =>
    (await putDocument(
      getProductsDatabaseName(),
      document,
    )) as CouchDBResponse,
  putProductType: async (document) =>
    (await putDocument(
      getProductsDatabaseName(),
      document,
    )) as CouchDBResponse,
};

export const createSchemaService = (
  persistence: SchemaPersistence = couchSchemaPersistence,
  options: SchemaServiceOptions = {},
) => {
  const availableRendererIds =
    options.availableRendererIds ?? [...bundledProductRendererIds];
  const now = options.now ?? (() => new Date().toISOString());

  const publishProductSchema = async (
    typeId: string,
    expectedRevision: string,
    actor: string,
  ): Promise<ProductSchemaVersionDocument> => {
    const productType = await persistence.getProductType(typeId);
    if (!productType) {
      throw new Error(`PRODUCT_TYPE_NOT_FOUND: ${typeId}`);
    }
    if (productType._rev !== expectedRevision) {
      throw new Error(`SCHEMA_CONFLICT: ${typeId}`);
    }

    if (productType.publishedVersion) {
      const [published, hasProducts] = await Promise.all([
        persistence.getPublishedSchema(typeId, productType.publishedVersion),
        persistence.hasProducts(typeId),
      ]);
      if (
        hasProducts &&
        published &&
        published.commerceMode !== productType.commerceMode
      ) {
        throw new Error(`COMMERCE_MODE_MIGRATION_REQUIRED: ${typeId}`);
      }
    }

    const [fragments, definitions, version] = await Promise.all([
      persistence.getFragments(productType.fragmentIds),
      persistence.getDefinitions(),
      persistence.getNextSchemaVersion(typeId),
    ]);
    const resolved = resolveProductSchema({
      type: productType,
      fragments,
      definitions,
      availableRendererIds,
    });
    const publishedAt = now();
    const versionDocument: ProductSchemaVersionDocument = {
      _id: `product_schema_version:${typeId}:${version}`,
      type: "product_schema_version",
      productTypeId: typeId,
      version,
      commerceMode: resolved.commerceMode,
      layout: resolved.layout,
      definitions: resolved.definitions,
      publishedBy: actor,
      publishedAt,
    };

    await persistence.putSchemaVersion(versionDocument);
    await persistence.putProductType({
      ...productType,
      status: "active",
      publishedVersion: version,
      updatedAt: publishedAt,
    });

    return versionDocument;
  };

  return { publishProductSchema };
};

export const publishProductSchema = (
  typeId: string,
  expectedRevision: string,
  actor: string,
): Promise<ProductSchemaVersionDocument> =>
  createSchemaService(undefined, {
    availableRendererIds: [
      ...bundledProductRendererIds,
      ...((useRuntimeConfig().products?.rendererIds as string[] | undefined) ?? []),
    ],
  }).publishProductSchema(typeId, expectedRevision, actor);

export const getProductSchemaVersion = (
  typeId: string,
  version: number,
): Promise<ProductSchemaVersionDocument | null> =>
  getDocument<ProductSchemaVersionDocument>(
    getProductsDatabaseName(),
    `product_schema_version:${typeId}:${version}`,
  );
