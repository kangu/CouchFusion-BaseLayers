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
    const documentId = `${documentType}:${input.id}`;
    const existing = await persistence.get(documentId);
    const timestamp = now();
    const document = {
      ...input,
      _id: documentId,
      type: documentType,
      createdAt: existing?.createdAt ?? input.createdAt ?? timestamp,
      updatedAt: timestamp,
    } as T;

    await persistence.put(document);
    return document;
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
