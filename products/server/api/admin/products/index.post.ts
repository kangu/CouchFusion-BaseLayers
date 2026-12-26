// POST /api/admin/products — Add new product. Admins only.
import { defineEventHandler, readBody } from "#database/http";
import { requireProductsAdmin } from "../../../utils/products-db";
import { saveProductFromBody } from "../../../utils/save-product";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const body = await readBody<Record<string, unknown>>(event);
  // A new product never takes an id or revision from the browser.
  const product = await saveProductFromBody({ ...body, id: undefined, _rev: undefined }, null);
  return { product };
});
