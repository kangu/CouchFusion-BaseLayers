// POST /api/admin/products/orders — Add order. Takes stock when created as Processing,
// On hold or Completed. Admins only.
import { defineEventHandler, readBody } from "#database/http";
import { requireProductsAdmin } from "../../../../utils/products-db";
import { saveOrderFromBody } from "../../../../utils/products-orders";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const body = await readBody<Record<string, unknown>>(event);
  const order = await saveOrderFromBody({ ...body, _rev: undefined }, null);
  return { order };
});
