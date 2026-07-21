import {
  deleteDocument,
  getDocument,
  getView,
  putDocument,
  type CouchDBResponse,
} from "#database/utils/couchdb";
import type { ProductCategoryDocument } from "#products/app/types/products";
import {
  assertValidCategoryParent,
  buildProductCategoryTree,
  type ProductCategoryNode,
} from "#products/app/utils/category-tree";
import { getProductsDatabaseName } from "#products/server/utils/database";

export type SaveCategoryInput = Omit<
  ProductCategoryDocument,
  "_id" | "type" | "createdAt" | "updatedAt"
> &
  Partial<
    Pick<
      ProductCategoryDocument,
      "_id" | "type" | "createdAt" | "updatedAt"
    >
  >;

export interface CategoryPersistence {
  list(): Promise<ProductCategoryDocument[]>;
  get(id: string): Promise<ProductCategoryDocument | null>;
  hasAssignedProducts(categoryId: string): Promise<boolean>;
  put(document: ProductCategoryDocument): Promise<CouchDBResponse>;
  remove(document: ProductCategoryDocument): Promise<void>;
}

const isCategoryDocument = (
  value: unknown,
): value is ProductCategoryDocument =>
  Boolean(
    value &&
      typeof value === "object" &&
      (value as { type?: unknown }).type === "product_category",
  );

const couchCategoryPersistence: CategoryPersistence = {
  list: async () => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "categories_by_parent",
      { include_docs: true },
    );
    return (response?.rows ?? [])
      .map((row) => row.doc)
      .filter(isCategoryDocument);
  },
  get: async (id) =>
    getDocument<ProductCategoryDocument>(
      getProductsDatabaseName(),
      id,
    ),
  hasAssignedProducts: async (categoryId) => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "products_by_category",
      {
        startkey: [categoryId],
        endkey: [categoryId, {}],
        limit: 1,
      },
    );
    if (!response) {
      throw new Error(`CATEGORY_REFERENCE_LOOKUP_FAILED: ${categoryId}`);
    }
    return Boolean(response.rows.length);
  },
  put: async (document) => {
    return await putDocument(getProductsDatabaseName(), document);
  },
  remove: async (document) => {
    if (!document._rev) {
      throw new Error(`CATEGORY_REVISION_REQUIRED: ${document.id}`);
    }
    await deleteDocument(
      getProductsDatabaseName(),
      document._id,
      document._rev,
    );
  },
};

const filterVisibleTree = (
  nodes: ProductCategoryNode[],
): ProductCategoryNode[] =>
  nodes
    .filter((node) => node.visible)
    .map((node) => ({
      ...node,
      children: filterVisibleTree(node.children),
    }));

export const createCategoryService = (
  persistence: CategoryPersistence = couchCategoryPersistence,
  now: () => string = () => new Date().toISOString(),
) => {
  const saveCategory = async (
    input: SaveCategoryInput,
    expectedRevision?: string,
  ): Promise<ProductCategoryDocument> => {
    const documents = await persistence.list();
    assertValidCategoryParent(input.id, input.parentId, documents);

    const slug = input.slug.trim().toLowerCase();
    const duplicate = documents.find(
      (document) =>
        document.id !== input.id &&
        document.slug.trim().toLowerCase() === slug,
    );
    if (duplicate) {
      throw new Error(`CATEGORY_SLUG_CONFLICT: ${slug}`);
    }

    const documentId = `product_category:${input.id}`;
    const existing = await persistence.get(documentId);
    if (existing?._rev !== expectedRevision) {
      throw new Error(`CATEGORY_CONFLICT: ${input.id}`);
    }
    const timestamp = now();
    const document: ProductCategoryDocument = {
      ...input,
      _id: documentId,
      type: "product_category",
      name: input.name.trim(),
      slug,
      createdAt: existing?.createdAt ?? input.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    const result = await persistence.put(document);
    return { ...document, ...(result?.rev ? { _rev: result.rev } : {}) };
  };

  const deleteCategory = async (
    id: string,
    expectedRevision: string | undefined,
  ): Promise<void> => {
    const [document, documents] = await Promise.all([
      persistence.get(`product_category:${id}`),
      persistence.list(),
    ]);
    if (!document) {
      throw new Error(`CATEGORY_NOT_FOUND: ${id}`);
    }
    if (document._rev !== expectedRevision) {
      throw new Error(`CATEGORY_CONFLICT: ${id}`);
    }
    if (documents.some((candidate) => candidate.parentId === id)) {
      throw new Error(`CATEGORY_HAS_CHILDREN: ${id}`);
    }
    if (await persistence.hasAssignedProducts(id)) {
      throw new Error(`CATEGORY_HAS_PRODUCTS: ${id}`);
    }
    await persistence.remove(document);
  };

  const getTree = async () => buildProductCategoryTree(await persistence.list());

  const getPublicTree = async () => filterVisibleTree(await getTree());

  const getPublicCategoryBySlug = async (
    slug: string,
  ): Promise<ProductCategoryDocument | null> =>
    (await persistence.list()).find(
      (document) => document.visible && document.slug === slug,
    ) ?? null;

  return {
    deleteCategory,
    getPublicCategoryBySlug,
    getPublicTree,
    getTree,
    saveCategory,
  };
};
