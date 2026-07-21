import {
  getDocument,
  getView,
  putDocument,
  type CouchDBResponse,
} from "#database/utils/couchdb";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductTypeDocument,
} from "#products/app/types/schema";
import { bundledProductRendererIds } from "#products/app/utils/renderer-ids";
import { resolveProductSchema } from "#products/app/utils/schema-resolution";
import { getProductsDatabaseName } from "#products/server/utils/database";

export type SchemaAdminDocument =
  | ProductFieldDefinitionDocument
  | ProductFormFragmentDocument
  | ProductTypeDocument;

export type SchemaAdminDocumentType = SchemaAdminDocument["type"];

export interface SchemaAdminWriteResult {
  id?: string;
  rev?: string;
  ok?: boolean;
}

export interface SchemaAdminPersistence {
  list(type: SchemaAdminDocumentType): Promise<SchemaAdminDocument[]>;
  get(id: string): Promise<SchemaAdminDocument | null>;
  put(document: SchemaAdminDocument): Promise<SchemaAdminWriteResult>;
  getFragments(ids: string[]): Promise<ProductFormFragmentDocument[]>;
  getDefinitions(): Promise<ProductFieldDefinitionDocument[]>;
  findProductTypeBySlug(slug: string): Promise<ProductTypeDocument | null>;
  findProductTypesByFragment(
    fragmentId: string,
  ): Promise<ProductTypeDocument[]>;
  hasProducts(productTypeId: string): Promise<boolean>;
  remove(id: string, revision: string): Promise<void>;
}

type SaveInput<T extends SchemaAdminDocument> = Omit<
  T,
  "_id" | "type" | "createdAt" | "updatedAt"
> &
  Partial<Pick<T, "_id" | "type" | "createdAt" | "updatedAt">>;

const isSchemaAdminDocument = (
  value: unknown,
): value is SchemaAdminDocument =>
  Boolean(
    value &&
      typeof value === "object" &&
      [
        "product_field_definition",
        "product_form_fragment",
        "product_type",
      ].includes((value as { type?: string }).type ?? ""),
  );

const isFieldDefinition = (
  value: SchemaAdminDocument,
): value is ProductFieldDefinitionDocument =>
  value.type === "product_field_definition";

const isProductType = (
  value: SchemaAdminDocument,
): value is ProductTypeDocument => value.type === "product_type";

const isRecordInput = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

const validLayout = (value: unknown): boolean => {
  if (!isRecordInput(value) || !Array.isArray(value.categories)) return false;
  return value.categories.every((category) => {
    if (
      !isRecordInput(category) ||
      typeof category.id !== "string" ||
      typeof category.title !== "string" ||
      !Array.isArray(category.sections)
    ) return false;
    return category.sections.every((section) => {
      if (
        !isRecordInput(section) ||
        typeof section.id !== "string" ||
        typeof section.title !== "string" ||
        !Array.isArray(section.placements)
      ) return false;
      return section.placements.every((placement) =>
        isRecordInput(placement) &&
        typeof placement.id === "string" &&
        typeof placement.fieldId === "string" &&
        ["product", "sku"].includes(String(placement.scope)) &&
        ["full", "half", "third"].includes(String(placement.width)) &&
        typeof placement.visible === "boolean" &&
        (placement.required === undefined || typeof placement.required === "boolean") &&
        (placement.helpText === undefined || typeof placement.helpText === "string"),
      );
    });
  });
};

const assertSchemaAdminInput = (
  documentType: SchemaAdminDocumentType,
  input: Record<string, unknown>,
): void => {
  if (typeof input.id !== "string" || !input.id.trim()) {
    throw new Error("INVALID_SCHEMA_INPUT: id");
  }
  if (documentType === "product_field_definition") {
    if (typeof input.key !== "string" || !input.key.trim()) throw new Error("INVALID_SCHEMA_INPUT: key");
    if (typeof input.label !== "string" || !input.label.trim()) throw new Error("INVALID_SCHEMA_INPUT: label");
    if (typeof input.rendererId !== "string" || !input.rendererId.trim()) throw new Error("INVALID_SCHEMA_INPUT: rendererId");
    if (!["product", "sku", "both"].includes(String(input.scope))) throw new Error("INVALID_SCHEMA_INPUT: scope");
    if (!["one", "many"].includes(String(input.cardinality))) throw new Error("INVALID_SCHEMA_INPUT: cardinality");
    if (!["string", "number", "boolean", "money", "image"].includes(String(input.valueType))) throw new Error("INVALID_SCHEMA_INPUT: valueType");
    if (!["active", "archived"].includes(String(input.status))) throw new Error("INVALID_SCHEMA_INPUT: status");
    if (typeof input.required !== "boolean" || typeof input.public !== "boolean") throw new Error("INVALID_SCHEMA_INPUT: flags");
    if (!Array.isArray(input.options) || input.options.some((option) =>
      !isRecordInput(option) || typeof option.label !== "string" ||
      (typeof option.value !== "string" && typeof option.value !== "number")
    )) throw new Error("INVALID_SCHEMA_INPUT: options");
    return;
  }
  if (typeof input.name !== "string" || !input.name.trim()) throw new Error("INVALID_SCHEMA_INPUT: name");
  if (typeof input.slug !== "string" || !input.slug.trim()) throw new Error("INVALID_SCHEMA_INPUT: slug");
  const layout = documentType === "product_type" ? input.localLayout : input.layout;
  if (!validLayout(layout)) throw new Error("INVALID_SCHEMA_INPUT: layout");
  if (documentType === "product_type") {
    if (!["simple", "variant"].includes(String(input.commerceMode))) throw new Error("INVALID_SCHEMA_INPUT: commerceMode");
    if (!Array.isArray(input.fragmentIds) || input.fragmentIds.some((id) => typeof id !== "string")) throw new Error("INVALID_SCHEMA_INPUT: fragmentIds");
  } else if (!["active", "archived"].includes(String(input.status))) {
    throw new Error("INVALID_SCHEMA_INPUT: status");
  }
};

const listSchemaDocuments = async (
  type: SchemaAdminDocumentType,
): Promise<SchemaAdminDocument[]> => {
  const response = await getView(
    getProductsDatabaseName(),
    "products",
    "schema_entities_by_type",
    {
      startkey: [type],
      endkey: [type, {}],
      include_docs: true,
    },
  );
  return (response?.rows ?? [])
    .map((row) => row.doc)
    .filter(isSchemaAdminDocument);
};

const couchSchemaAdminPersistence: SchemaAdminPersistence = {
  list: listSchemaDocuments,
  get: async (id) =>
    getDocument<SchemaAdminDocument>(getProductsDatabaseName(), id),
  put: async (document) =>
    (await putDocument(getProductsDatabaseName(), document)) as CouchDBResponse,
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
  getDefinitions: async () =>
    (await listSchemaDocuments("product_field_definition"))
      .filter(isFieldDefinition),
  findProductTypeBySlug: async (slug) =>
    (await listSchemaDocuments("product_type"))
      .filter(isProductType)
      .find((type) => type.slug === slug) ?? null,
  findProductTypesByFragment: async (fragmentId) => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "schema_entities_by_type",
      {
        startkey: ["product_type"],
        endkey: ["product_type", {}],
        include_docs: true,
      },
    );
    if (!response) {
      throw new Error(
        `PRODUCT_FORM_FRAGMENT_REFERENCE_LOOKUP_FAILED: ${fragmentId}`,
      );
    }
    return response.rows
      .map((row) => row.doc)
      .filter(isSchemaAdminDocument)
      .filter(isProductType)
      .filter((type) => type.fragmentIds.includes(fragmentId));
  },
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
    if (!response) {
      throw new Error(`PRODUCT_TYPE_REFERENCE_LOOKUP_FAILED: ${productTypeId}`);
    }
    return Boolean(response.rows?.length);
  },
  remove: async (id, revision) => {
    await putDocument(getProductsDatabaseName(), {
      _id: id,
      _rev: revision,
      _deleted: true,
    });
  },
};

export const createSchemaAdminService = (
  persistence: SchemaAdminPersistence = couchSchemaAdminPersistence,
  now: () => string = () => new Date().toISOString(),
  availableRendererIds: string[] = [...bundledProductRendererIds],
) => {
  const save = async <T extends SchemaAdminDocument>(
    documentType: T["type"],
    input: SaveInput<T>,
    conflictPrefix?: string,
  ): Promise<T> => {
    assertSchemaAdminInput(
      documentType,
      input as unknown as Record<string, unknown>,
    );
    const documentId = `${documentType}:${input.id}`;
    const existing = await persistence.get(documentId);
    if (conflictPrefix && existing && input._rev !== existing._rev) {
      throw new Error(`${conflictPrefix}: ${input.id}`);
    }
    const timestamp = now();
    const document = {
      ...input,
      _id: documentId,
      type: documentType,
      createdAt:
        existing?.createdAt ??
        (typeof input.createdAt === "string" && input.createdAt
          ? input.createdAt
          : timestamp),
      updatedAt: timestamp,
    } as T;

    const result = await persistence.put(document);
    return {
      ...document,
      ...(result.rev ? { _rev: result.rev } : {}),
    };
  };

  const saveFieldDefinition = (
    input: SaveInput<ProductFieldDefinitionDocument>,
  ) => save<ProductFieldDefinitionDocument>(
    "product_field_definition",
    input,
    "PRODUCT_FIELD_DEFINITION_CONFLICT",
  );

  const saveFragment = (input: SaveInput<ProductFormFragmentDocument>) =>
    save<ProductFormFragmentDocument>(
      "product_form_fragment",
      input,
      "PRODUCT_FORM_FRAGMENT_CONFLICT",
    );

  const saveProductType = async (
    input: SaveInput<ProductTypeDocument>,
  ): Promise<ProductTypeDocument> => {
    assertSchemaAdminInput(
      "product_type",
      input as unknown as Record<string, unknown>,
    );
    const documentId = `product_type:${input.id}`;
    const existingDocument = await persistence.get(documentId);
    const existing = existingDocument?.type === "product_type"
      ? existingDocument
      : null;
    if (existing && input._rev !== existing._rev) {
      throw new Error(`PRODUCT_TYPE_CONFLICT: ${input.id}`);
    }
    const slugMatch = await persistence.findProductTypeBySlug(input.slug);
    if (slugMatch && slugMatch.id !== input.id) {
      throw new Error(`PRODUCT_TYPE_SLUG_CONFLICT: ${input.slug}`);
    }
    if (
      existing &&
      existing.commerceMode !== input.commerceMode &&
      ((existing.productReferences?.length ?? 0) > 0 ||
        await persistence.hasProducts(input.id))
    ) {
      throw new Error(`COMMERCE_MODE_MIGRATION_REQUIRED: ${input.id}`);
    }

    const [fragments, definitions] = await Promise.all([
      persistence.getFragments(input.fragmentIds),
      persistence.getDefinitions(),
    ]);
    const resolved = resolveProductSchema({
      type: input as ProductTypeDocument,
      fragments,
      definitions,
      availableRendererIds,
    });
    const timestamp = now();
    const document: ProductTypeDocument = {
      _id: documentId,
      ...(existing?._rev ? { _rev: existing._rev } : {}),
      type: "product_type",
      id: input.id,
      name: input.name.trim(),
      slug: input.slug.trim(),
      commerceMode: input.commerceMode,
      fragmentIds: [...input.fragmentIds],
      localLayout: structuredClone(input.localLayout),
      resolvedLayout: resolved.resolvedLayout,
      definitions: resolved.definitions,
      productReferences: [
        ...(existing?.productReferences ?? input.productReferences ?? []),
      ],
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    const result = await persistence.put(document);
    return { ...document, ...(result.rev ? { _rev: result.rev } : {}) };
  };

  const deleteProductType = async (
    id: string,
    expectedRevision: string,
  ): Promise<void> => {
    const document = await persistence.get(`product_type:${id}`);
    if (!document || document.type !== "product_type") {
      throw new Error(`PRODUCT_TYPE_NOT_FOUND: ${id}`);
    }
    if (document._rev !== expectedRevision) {
      throw new Error(`PRODUCT_TYPE_CONFLICT: ${id}`);
    }
    if (
      (document.productReferences?.length ?? 0) > 0 ||
      await persistence.hasProducts(id)
    ) {
      throw new Error(`PRODUCT_TYPE_IN_USE: ${id}`);
    }
    await persistence.remove(document._id, expectedRevision);
  };

  const deleteFragment = async (
    id: string,
    expectedRevision: string,
  ): Promise<void> => {
    const document = await persistence.get(`product_form_fragment:${id}`);
    if (!document || document.type !== "product_form_fragment") {
      throw new Error(`PRODUCT_FORM_FRAGMENT_NOT_FOUND: ${id}`);
    }
    if (document._rev !== expectedRevision) {
      throw new Error(`PRODUCT_FORM_FRAGMENT_CONFLICT: ${id}`);
    }
    const referencingTypes = await persistence.findProductTypesByFragment(id);
    if (referencingTypes.length) {
      throw new Error(`PRODUCT_FORM_FRAGMENT_IN_USE: ${id}`);
    }
    await persistence.remove(document._id, expectedRevision);
  };

  const listFieldDefinitions = async () =>
    (await persistence.list("product_field_definition"))
      .filter(isFieldDefinition);

  const listFragments = async () =>
    (await persistence.list("product_form_fragment"))
      .filter(
        (document): document is ProductFormFragmentDocument =>
          document.type === "product_form_fragment",
      );

  const listProductTypes = async () =>
    (await persistence.list("product_type")).filter(isProductType);

  const materializeLegacyProductTypes = async (): Promise<number> => {
    const productTypes = await listProductTypes();
    const legacyTypes = productTypes.filter((productType) =>
      !productType.resolvedLayout || !productType.definitions
    );
    for (const productType of legacyTypes) {
      await saveProductType(productType);
    }
    return legacyTypes.length;
  };

  return {
    deleteFragment,
    deleteProductType,
    listFieldDefinitions,
    listFragments,
    listProductTypes,
    materializeLegacyProductTypes,
    saveFieldDefinition,
    saveFragment,
    saveProductType,
  };
};

export const createRuntimeSchemaAdminService = () =>
  createSchemaAdminService(
    undefined,
    undefined,
    [
      ...bundledProductRendererIds,
      ...((useRuntimeConfig().products?.rendererIds as string[] | undefined) ?? []),
    ],
  );
