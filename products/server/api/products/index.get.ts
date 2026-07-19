import { defineEventHandler, getQuery } from "h3";
import { createCatalogService } from "#products/server/services/catalog-service";

export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const data = await createCatalogService().listPublicProducts({
    cursor: typeof query.cursor === "string" ? query.cursor : undefined,
    limit: Number(query.limit) || 20,
    productTypeId:
      typeof query.productTypeId === "string" ? query.productTypeId : undefined,
  });

  return { data, issues: [] };
});
