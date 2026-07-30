import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createRuntimeProductTypeAdminService } from "#products/server/services/product-type-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { withCatalogErrorNormalization } from "#products/server/utils/catalog-errors";

interface DeleteProductTypeBody {
  revision?: string;
}

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:types:manage");
  const id = getRouterParam(event, "id");
  const body = await readBody<DeleteProductTypeBody>(event);
  if (!id || !body.revision) {
    throw createError({
      statusCode: 400,
      statusMessage: "Product type ID and revision required",
    });
  }
  await withCatalogErrorNormalization(() =>
    createRuntimeProductTypeAdminService().deleteProductType(
      id,
      body.revision!,
    ),
  );
  return { data: { id }, issues: [] };
});
