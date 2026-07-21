import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import {
  createCatalogService,
  type SaveProductInput,
} from "#products/server/services/catalog-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { withCatalogErrorNormalization } from "#products/server/utils/catalog-errors";

interface UpdateProductBody {
  product: SaveProductInput;
  expectedRevision: string;
}

export default defineEventHandler(async (event) => {
  const session = await assertProductsCapability(event, "products:catalog:edit");
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: "Product ID required" });
  }
  const body = await readBody<UpdateProductBody>(event);
  const data = await withCatalogErrorNormalization(() => createCatalogService().saveProduct(
    { ...body.product, id },
    body.expectedRevision,
    session.userCtx.name ?? "unknown",
  ));

  return { data, issues: [] };
});
