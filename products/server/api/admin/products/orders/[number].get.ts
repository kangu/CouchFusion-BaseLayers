// GET /api/admin/products/orders/:number — one order. Admins only.
import { createError, defineEventHandler, getRouterParam } from "#database/http";
import { requireProductsAdmin } from "../../../../utils/products-db";
import { getOrderDocument } from "../../../../utils/products-orders";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const order = await getOrderDocument(Number(getRouterParam(event, "number")));
  if (!order) throw createError({ statusCode: 404, statusMessage: "Order not found" });
  return { order };
});
