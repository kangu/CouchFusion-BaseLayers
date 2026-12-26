// CouchDB storage for the products layer: database `<dbLoginPrefix>-products`.
// One document per product (variations included) and one per category.
import { createError, getCookie, type H3Event, useRuntimeConfig } from "#database/http";
import {
  bulkDocs,
  getAllDocs,
  getDocument,
  getSession,
  getView,
  initializeDatabase,
  putDocument,
  deleteDocument,
} from "#database/utils/couchdb";
import { productsDesignDocument } from "../../utils/design-documents";
import {
  CATEGORY_DOC_PREFIX,
  PRODUCT_DOC_PREFIX,
  categoryDocId,
  productDocId,
  type ProductCategoryDocument,
  type ProductDocument,
  type ProductErrors,
} from "../../utils/product";

export const getProductsDatabaseName = (): string => {
  const prefix = useRuntimeConfig().dbLoginPrefix;
  if (!prefix || typeof prefix !== "string") {
    throw createError({ statusCode: 500, statusMessage: "Server configuration error: dbLoginPrefix is missing" });
  }
  return `${prefix}-products`;
};

let ready: Promise<string> | null = null;

/** Creates the database and its views on first use. */
export const ensureProductsDatabase = (): Promise<string> => {
  ready ??= (async () => {
    const name = getProductsDatabaseName();
    await initializeDatabase(name, [productsDesignDocument]);
    return name;
  })().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
};

/** Admins only. Anyone else gets 404, like the other admin areas. */
export const requireProductsAdmin = async (event: H3Event): Promise<void> => {
  const token = getCookie(event, "AuthSession");
  const session = token ? await getSession({ authSessionCookie: token }) : null;
  const roles = session?.userCtx?.roles;
  if (!Array.isArray(roles) || !roles.includes("admin")) {
    throw createError({ statusCode: 404, statusMessage: "Not found" });
  }
};

export const productsValidationError = (errors: ProductErrors) =>
  createError({ statusCode: 422, statusMessage: "Please correct the highlighted fields", data: { errors } });

const isConflict = (error: unknown) => error instanceof Error && /CouchDB error: conflict/.test(error.message);

/** Saves a document; a stale `_rev` becomes a readable 409. */
export const saveProductsDocument = async <T extends { _id: string; _rev?: string }>(document: T): Promise<T> => {
  const db = await ensureProductsDatabase();
  try {
    const result = await putDocument(db, document);
    return { ...document, _rev: result.rev };
  } catch (error) {
    if (isConflict(error)) {
      throw createError({
        statusCode: 409,
        statusMessage: "Someone else saved this in the meantime. Reload the page to see their changes.",
      });
    }
    throw error;
  }
};

const listByPrefix = async <T>(prefix: string, type: string): Promise<T[]> => {
  const db = await ensureProductsDatabase();
  const response = await getAllDocs(db, { startkey: prefix, endkey: `${prefix}￰`, include_docs: true });
  return (response?.rows ?? [])
    .map((row) => row.doc as (T & { type?: string }) | undefined)
    .filter((doc): doc is T & { type?: string } => doc?.type === type);
};

export const listProductDocuments = () => listByPrefix<ProductDocument>(PRODUCT_DOC_PREFIX, "product");
export const listCategoryDocuments = () =>
  listByPrefix<ProductCategoryDocument>(CATEGORY_DOC_PREFIX, "product_category");

export const getProductDocument = async (id: string): Promise<ProductDocument | null> => {
  const doc = await getDocument<ProductDocument>(await ensureProductsDatabase(), productDocId(id));
  return doc?.type === "product" ? doc : null;
};

export const getCategoryDocument = async (id: string): Promise<ProductCategoryDocument | null> => {
  const doc = await getDocument<ProductCategoryDocument>(await ensureProductsDatabase(), categoryDocId(id));
  return doc?.type === "product_category" ? doc : null;
};

export const removeProductsDocument = async (id: string, rev: string) =>
  deleteDocument(await ensureProductsDatabase(), id, rev);

export const saveProductsDocuments = async <T extends { _id: string; _rev?: string }>(documents: T[]) =>
  documents.length ? bulkDocs(await ensureProductsDatabase(), documents) : [];

const idsFor = async (view: string, key: string): Promise<string[]> => {
  const response = await getView(await ensureProductsDatabase(), "products", view, { key });
  return (response?.rows ?? []).map((row) => String(row.id));
};

/** WordPress-style unique slug: "shirt", then "shirt-2", "shirt-3", … */
export const uniqueProductsSlug = async (view: "products_by_slug" | "categories_by_slug", slug: string, ownDocId: string) => {
  const base = slug || "item";
  for (let n = 1; n < 1000; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    const owners = await idsFor(view, candidate);
    if (owners.every((owner) => owner === ownDocId)) return candidate;
  }
  return `${base}-${Date.now()}`;
};

/** SKUs must be unique across the shop (as in WooCommerce). Returns the field errors. */
export const productSkuConflicts = async (product: ProductDocument): Promise<ProductErrors> => {
  const errors: ProductErrors = {};
  const check = async (sku: string, path: string) => {
    if (!sku) return;
    const owners = await idsFor("products_by_sku", sku);
    if (owners.some((owner) => owner !== product._id)) errors[path] = `SKU “${sku}” is already used by another product.`;
  };
  const skus: Array<[path: string, sku: string]> = [["sku", product.sku]];
  if (product.productType === "variable") {
    product.variations.forEach((variation, index) => skus.push([`variations.${index}.sku`, variation.sku]));
  }
  const seen = new Set<string>();
  for (const [path, sku] of skus) {
    if (!sku) continue;
    if (seen.has(sku)) errors[path] = `SKU “${sku}” is used twice in this product.`;
    seen.add(sku);
  }
  await Promise.all(skus.map(([path, sku]) => check(sku, path)));
  return errors;
};
