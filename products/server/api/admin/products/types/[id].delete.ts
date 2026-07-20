import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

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
  await createRuntimeSchemaAdminService().deleteProductType(id, body.revision);
  return { data: { id }, issues: [] };
});
