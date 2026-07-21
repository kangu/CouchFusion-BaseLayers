import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createInventoryService } from "#products/server/services/inventory-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { withCatalogErrorNormalization } from "#products/server/utils/catalog-errors";

interface SetInventoryBody {
  available: number;
  expectedRevision?: string;
}

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:inventory:edit");
  const skuId = getRouterParam(event, "skuId");
  if (!skuId) {
    throw createError({ statusCode: 400, statusMessage: "SKU ID required" });
  }
  const body = await readBody<SetInventoryBody>(event);
  const data = await withCatalogErrorNormalization(() => createInventoryService().setInventory(
    skuId,
    body.available,
    body.expectedRevision,
  ));

  return { data, issues: [] };
});
