import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import type { ProductSkuInput } from "#products/app/utils/commerce-documents";
import { createCatalogService } from "#products/server/services/catalog-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { withCatalogErrorNormalization } from "#products/server/utils/catalog-errors";

interface UpdateSkuBody {
  sku: ProductSkuInput;
  expectedRevision: string;
}

export default defineEventHandler(async (event) => {
  const session = await assertProductsCapability(event, "products:catalog:edit");
  const productId = getRouterParam(event, "id");
  const skuId = getRouterParam(event, "skuId");
  if (!productId || !skuId) {
    throw createError({
      statusCode: 400,
      statusMessage: "Product and SKU IDs required",
    });
  }
  const body = await readBody<UpdateSkuBody>(event);
  const data = await withCatalogErrorNormalization(() => createCatalogService().saveProductSku(
    productId,
    { ...body.sku, id: skuId },
    body.expectedRevision,
    session.userCtx.name ?? "unknown",
  ));

  return { data, issues: [] };
});
