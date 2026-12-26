// GET /api/admin/products/:id — one product for the editor. Admins only.
import { createError, defineEventHandler, getRouterParam } from "#database/http";
import { getProductDocument, requireProductsAdmin } from "../../../utils/products-db";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const product = await getProductDocument(String(getRouterParam(event, "id")));
  if (!product) throw createError({ statusCode: 404, statusMessage: "Product not found" });
  return { product };
});
