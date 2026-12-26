// DELETE /api/admin/products/orders/:number — delete permanently. Only orders that hold no
// stock (Pending payment, Cancelled, Refunded), so deleting never loses track of stock.
import { createError, defineEventHandler, getRouterParam } from "#database/http";
import { holdsStock } from "../../../../../utils/order";
import { removeProductsDocument, requireProductsAdmin } from "../../../../utils/products-db";
import { getOrderDocument } from "../../../../utils/products-orders";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const order = await getOrderDocument(Number(getRouterParam(event, "number")));
  if (!order?._rev) throw createError({ statusCode: 404, statusMessage: "Order not found" });
  if (holdsStock(order.status) || order.items.some((item) => item.stockReduced > 0)) {
    throw createError({
      statusCode: 409,
      statusMessage: "This order holds stock. Cancel or refund it first, so the stock is put back.",
    });
  }
  await removeProductsDocument(order._id, order._rev);
  return { deleted: true };
});
