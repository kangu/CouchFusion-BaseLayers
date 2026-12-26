// PUT /api/admin/products/orders/:number — save the order (status, customer, lines, note).
// Stock moves with the change; the body carries the loaded `_rev`. Admins only.
import { createError, defineEventHandler, getRouterParam, readBody } from "#database/http";
import { requireProductsAdmin } from "../../../../utils/products-db";
import { getOrderDocument, saveOrderFromBody } from "../../../../utils/products-orders";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const existing = await getOrderDocument(Number(getRouterParam(event, "number")));
  if (!existing) throw createError({ statusCode: 404, statusMessage: "Order not found" });
  const order = await saveOrderFromBody(await readBody(event), existing);
  return { order };
});
