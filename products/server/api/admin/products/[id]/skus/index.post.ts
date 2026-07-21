import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import type { ProductSkuInput } from "#products/app/utils/commerce-documents";
import { createCatalogService } from "#products/server/services/catalog-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { withCatalogErrorNormalization } from "#products/server/utils/catalog-errors";

export default defineEventHandler(async (event) => {
  const session = await assertProductsCapability(event, "products:catalog:edit");
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: "Product ID required" });
  }
  const body = await readBody<ProductSkuInput>(event);
  const data = await withCatalogErrorNormalization(() => createCatalogService().saveProductSku(
    id,
    body,
    undefined,
    session.userCtx.name ?? "unknown",
  ));

  return { data, issues: [] };
});
