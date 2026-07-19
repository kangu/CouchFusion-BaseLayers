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
    if (!["draft", "active", "archived"].includes(String(input.status))) throw new Error("INVALID_SCHEMA_INPUT: status");
    if (!Array.isArray(input.fragmentIds) || input.fragmentIds.some((id) => typeof id !== "string")) throw new Error("INVALID_SCHEMA_INPUT: fragmentIds");
  } else if (!["active", "archived"].includes(String(input.status))) {
    throw new Error("INVALID_SCHEMA_INPUT: status");
  }
};

const couchSchemaAdminPersistence: SchemaAdminPersistence = {
  list: async (type) => {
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
  },
  get: async (id) =>
    getDocument<SchemaAdminDocument>(getProductsDatabaseName(), id),
  put: async (document) =>
    (await putDocument(
      getProductsDatabaseName(),
      document,
    )) as CouchDBResponse,
};

export const createSchemaAdminService = (
  persistence: SchemaAdminPersistence = couchSchemaAdminPersistence,
  now: () => string = () => new Date().toISOString(),
) => {
  const save = async <T extends SchemaAdminDocument>(
    documentType: T["type"],
    input: SaveInput<T>,
  ): Promise<T> => {
    assertSchemaAdminInput(documentType, input as unknown as Record<string, unknown>);
    const documentId = `${documentType}:${input.id}`;
    const existing = await persistence.get(documentId);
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
  ) => save<ProductFieldDefinitionDocument>("product_field_definition", input);

  const saveFragment = (input: SaveInput<ProductFormFragmentDocument>) =>
    save<ProductFormFragmentDocument>("product_form_fragment", input);

  const saveProductType = (input: SaveInput<ProductTypeDocument>) =>
    save<ProductTypeDocument>("product_type", input);

  const listFieldDefinitions = async () =>
    (await persistence.list(
      "product_field_definition",
    )) as ProductFieldDefinitionDocument[];

  const listFragments = async () =>
    (await persistence.list(
      "product_form_fragment",
    )) as ProductFormFragmentDocument[];

  const listProductTypes = async () =>
    (await persistence.list("product_type")) as ProductTypeDocument[];

  return {
    listFieldDefinitions,
    listFragments,
    listProductTypes,
    saveFieldDefinition,
    saveFragment,
    saveProductType,
  };
};
