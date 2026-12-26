// PUT /api/admin/products/:id — save the whole product (also Move to trash / Restore).
// The body carries the `_rev` the editor loaded; a stale one answers 409. Admins only.
import { createError, defineEventHandler, getRouterParam, readBody } from "#database/http";
import { getProductDocument, requireProductsAdmin } from "../../../utils/products-db";
import { saveProductFromBody } from "../../../utils/save-product";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const existing = await getProductDocument(String(getRouterParam(event, "id")));
  if (!existing) throw createError({ statusCode: 404, statusMessage: "Product not found" });
  const product = await saveProductFromBody(await readBody(event), existing);
  return { product };
});
