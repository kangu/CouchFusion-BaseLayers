import { createError, defineEventHandler, getRouterParam } from "h3";
import { createCatalogService } from "#products/server/services/catalog-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:catalog:view");
  const id = getRouterParam(event, "id");
  const data = id ? await createCatalogService().getProductAggregate(id) : null;
  if (!data) {
    throw createError({ statusCode: 404, statusMessage: "Product not found" });
  }

  return { data, issues: [] };
});
