import { defineEventHandler, getQuery } from "h3";
import type { ProductStatus } from "#products/app/types/products";
import { createCatalogService } from "#products/server/services/catalog-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

const isProductStatus = (value: unknown): value is ProductStatus =>
  value === "draft" || value === "active" || value === "archived";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:catalog:view");
  const query = getQuery(event);
  const data = await createCatalogService().listProducts({
    cursor: typeof query.cursor === "string" ? query.cursor : undefined,
    limit: Number(query.limit) || 20,
    status: isProductStatus(query.status) ? query.status : undefined,
    productTypeId:
      typeof query.productTypeId === "string" ? query.productTypeId : undefined,
  });

  return { data, issues: [] };
});
