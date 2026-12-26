// Shared by POST (create) and PUT (update): check, make the slug unique, check SKUs, store.
import { createError } from "#database/http";
import { normalizeProduct, productDocId, type ProductDocument } from "../../utils/product";
import {
  productSkuConflicts,
  productsValidationError,
  saveProductsDocument,
  uniqueProductsSlug,
} from "./products-db";

export const saveProductFromBody = async (
  body: unknown,
  existing: ProductDocument | null,
): Promise<ProductDocument> => {
  const { product, errors } = normalizeProduct(body, existing);
  if (Object.keys(errors).length) throw productsValidationError(errors);

  const _id = productDocId(product.id);
  const rev = (body as { _rev?: unknown } | null)?._rev;
  if (existing && rev !== existing._rev) {
    throw createError({
      statusCode: 409,
      statusMessage: "This product changed since you opened it (another admin, or an order that moved its stock). Reload the page to see the latest version.",
    });
  }

  const document: ProductDocument = {
    ...product,
    slug: await uniqueProductsSlug("products_by_slug", product.slug, _id),
    _id,
    ...(existing?._rev ? { _rev: existing._rev } : {}),
    type: "product",
  };
  const skuErrors = await productSkuConflicts(document);
  if (Object.keys(skuErrors).length) throw productsValidationError(skuErrors);

  return saveProductsDocument(document);
};
