// DELETE /api/admin/products/:id — Delete permanently. Only from the Trash, as in WordPress.
import { createError, defineEventHandler, getRouterParam } from "#database/http";
import { getProductDocument, removeProductsDocument, requireProductsAdmin } from "../../../utils/products-db";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const product = await getProductDocument(String(getRouterParam(event, "id")));
  if (!product?._rev) throw createError({ statusCode: 404, statusMessage: "Product not found" });
  if (product.status !== "trash") {
    throw createError({ statusCode: 409, statusMessage: "Move the product to the Trash before deleting it permanently." });
  }
  await removeProductsDocument(product._id, product._rev);
  return { deleted: true };
});
