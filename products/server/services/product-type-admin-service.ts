import {
  getDocument,
  getView,
  putDocument,
  type CouchDBResponse,
} from "#database/utils/couchdb";
import type { ProductTypeDocument } from "#products/app/types/schema";
import { assertValidProductTypeForm } from "#products/app/utils/product-type-fields";
import { getProductsDatabaseName } from "#products/server/utils/database";

export type SaveProductTypeInput = Omit<
  ProductTypeDocument,
  "_id" | "type" | "createdAt" | "updatedAt"
> &
  Partial<
    Pick<ProductTypeDocument, "_id" | "type" | "createdAt" | "updatedAt">
  >;

export interface ProductTypeAdminPersistence {
  listProductTypes(): Promise<unknown[]>;
  get(id: string): Promise<unknown | null>;
  put(
    document: ProductTypeDocument,
  ): Promise<{ id?: string; rev?: string; ok?: boolean }>;
  findProductTypeBySlug(slug: string): Promise<ProductTypeDocument | null>;
  hasProducts(productTypeId: string): Promise<boolean>;
  remove(id: string, revision: string): Promise<void>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

export const isEmbeddedProductTypeDocument = (
  value: unknown,
): value is ProductTypeDocument => {
  if (
    !isRecord(value) ||
    value.type !== "product_type" ||
    typeof value._id !== "string" ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.slug !== "string" ||
    (value.commerceMode !== "simple" && value.commerceMode !== "variant") ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string"
  ) {
    return false;
  }
  try {
    assertValidProductTypeForm(
      value.form as ProductTypeDocument["form"],
    );
    return true;
  } catch {
    return false;
  }
};

const firstProductType = (
  rows: Array<{ doc?: unknown }> | undefined,
): ProductTypeDocument | null =>
  rows?.map((row) => row.doc).find(isEmbeddedProductTypeDocument) ?? null;

const couchProductTypeAdminPersistence: ProductTypeAdminPersistence = {
  listProductTypes: async () => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "product_types_by_updated_at",
      { include_docs: true, descending: true },
    );
    return (response?.rows ?? []).map((row) => row.doc);
  },
  get: async (id) =>
    getDocument<unknown>(getProductsDatabaseName(), id),
  put: async (document) =>
    (await putDocument(
      getProductsDatabaseName(),
      document,
    )) as CouchDBResponse,
  findProductTypeBySlug: async (slug) => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "product_types_by_slug",
      { key: slug, include_docs: true, limit: 1 },
    );
    return firstProductType(response?.rows);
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

const assertProductTypeInput = (input: SaveProductTypeInput): void => {
  if (!input.id?.trim()) throw new Error("INVALID_PRODUCT_TYPE_INPUT: id");
  if (!input.name?.trim()) throw new Error("INVALID_PRODUCT_TYPE_INPUT: name");
  if (!input.slug?.trim()) throw new Error("INVALID_PRODUCT_TYPE_INPUT: slug");
  if (input.commerceMode !== "simple" && input.commerceMode !== "variant") {
    throw new Error("INVALID_PRODUCT_TYPE_INPUT: commerceMode");
  }
  assertValidProductTypeForm(input.form);
};

export const createProductTypeAdminService = (
  persistence: ProductTypeAdminPersistence = couchProductTypeAdminPersistence,
  now: () => string = () => new Date().toISOString(),
) => {
  const listProductTypes = async (): Promise<ProductTypeDocument[]> =>
    (await persistence.listProductTypes()).filter(
      isEmbeddedProductTypeDocument,
    );

  const saveProductType = async (
    input: SaveProductTypeInput,
  ): Promise<ProductTypeDocument> => {
    assertProductTypeInput(input);
    const documentId = `product_type:${input.id}`;
    const existingValue = await persistence.get(documentId);
    const existing = isEmbeddedProductTypeDocument(existingValue)
      ? existingValue
      : null;
    if (existingValue !== null && !existing) {
      throw new Error(`PRODUCT_TYPE_ID_CONFLICT: ${input.id}`);
    }
    if (existing && input._rev !== existing._rev) {
      throw new Error(`PRODUCT_TYPE_CONFLICT: ${input.id}`);
    }

    const slug = input.slug.trim();
    const slugMatch = await persistence.findProductTypeBySlug(slug);
    if (slugMatch && slugMatch.id !== input.id) {
      throw new Error(`PRODUCT_TYPE_SLUG_CONFLICT: ${slug}`);
    }

    if (
      existing &&
      existing.commerceMode !== input.commerceMode &&
      ((existing.productReferences?.length ?? 0) > 0 ||
        (await persistence.hasProducts(input.id)))
    ) {
      throw new Error(`COMMERCE_MODE_MIGRATION_REQUIRED: ${input.id}`);
    }

    const timestamp = now();
    const document: ProductTypeDocument = {
      _id: documentId,
      ...(existing?._rev ? { _rev: existing._rev } : {}),
      type: "product_type",
      id: input.id,
      name: input.name.trim(),
      slug,
      commerceMode: input.commerceMode,
      form: structuredClone(input.form),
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
    const value = await persistence.get(`product_type:${id}`);
    if (!isEmbeddedProductTypeDocument(value)) {
      throw new Error(`PRODUCT_TYPE_NOT_FOUND: ${id}`);
    }
    if (value._rev !== expectedRevision) {
      throw new Error(`PRODUCT_TYPE_CONFLICT: ${id}`);
    }
    if (
      (value.productReferences?.length ?? 0) > 0 ||
      (await persistence.hasProducts(id))
    ) {
      throw new Error(`PRODUCT_TYPE_IN_USE: ${id}`);
    }
    await persistence.remove(value._id, expectedRevision);
  };

  return {
    deleteProductType,
    listProductTypes,
    saveProductType,
  };
};

export const createRuntimeProductTypeAdminService = () =>
  createProductTypeAdminService();
