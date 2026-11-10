// GET /api/admin/products/orders?status=&search=&product=
// The Orders list, newest first, with the counts for the status tabs. `product` keeps the orders
// that contain that product. Admins only.
import { defineEventHandler, getQuery } from "h3";
import { ORDER_STATUSES, customerName, orderTotals } from "../../../../../utils/order";
import { requireProductsAdmin } from "../../../../utils/products-db";
import { listOrderDocuments } from "../../../../utils/products-orders";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const query = getQuery(event);
  const status = typeof query.status === "string" ? query.status : "all";
  const search = typeof query.search === "string" ? query.search.trim().toLowerCase().replace(/^#/, "") : "";
  const product = typeof query.product === "string" ? query.product : "";

  const all = await listOrderDocuments();
  const relevant = product ? all.filter((order) => order.items.some((item) => item.productId === product)) : all;
  const counts = Object.fromEntries([
    ["all", relevant.length],
    ...ORDER_STATUSES.map((value) => [value, relevant.filter((order) => order.status === value).length]),
  ]);

  const orders = relevant
    .filter((order) => status === "all" || order.status === status)
    .filter((order) => {
      if (!search) return true;
      const haystack = [
        String(order.number),
        customerName(order),
        order.billing.email,
        order.billing.phone,
        ...order.items.flatMap((item) => [item.name, item.sku]),
      ].join(" ").toLowerCase();
      return haystack.includes(search);
    })
    .sort((a, b) => b.number - a.number)
    .map((order) => ({
      number: order.number,
      status: order.status,
      customer: customerName(order),
      email: order.billing.email,
      createdAt: order.createdAt,
      currency: order.currency,
      itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
      items: order.items.map((item) => ({ name: item.name, quantity: item.quantity })),
      total: orderTotals(order).total,
    }));

  return { orders, counts };
});
