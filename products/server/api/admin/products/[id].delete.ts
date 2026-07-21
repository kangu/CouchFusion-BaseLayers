import {
  createError,
  defineEventHandler,
  getQuery,
  getRouterParam,
} from "h3";
import { createCatalogService } from "#products/server/services/catalog-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { withCatalogErrorNormalization } from "#products/server/utils/catalog-errors";

export default defineEventHandler(async (event) => {
  const session = await assertProductsCapability(event, "products:catalog:edit");
  const id = getRouterParam(event, "id");
  const revision = getQuery(event).revision;
  if (!id || typeof revision !== "string") {
    throw createError({
      statusCode: 400,
      statusMessage: "Product ID and revision required",
    });
  }
  const data = await withCatalogErrorNormalization(() => createCatalogService().archiveProduct(
    id,
    revision,
    session.userCtx.name ?? "unknown",
  ));

  return { data, issues: [] };
});
