import { defineEventHandler, readBody } from "h3";
import {
  createCatalogService,
  type SaveProductInput,
} from "#products/server/services/catalog-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { withCatalogErrorNormalization } from "#products/server/utils/catalog-errors";

export default defineEventHandler(async (event) => {
  const session = await assertProductsCapability(event, "products:catalog:edit");
  const body = await readBody<SaveProductInput>(event);
  const data = await withCatalogErrorNormalization(() => createCatalogService().saveProduct(
    body,
    undefined,
    session.userCtx.name ?? "unknown",
  ));

  return { data, issues: [] };
});
