import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createRuntimeProductTypeAdminService } from "#products/server/services/product-type-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

type SaveProductTypeInput = Parameters<
  ReturnType<typeof createRuntimeProductTypeAdminService>["saveProductType"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:types:manage");
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: "Product type ID required",
    });
  }
  const body = await readBody<SaveProductTypeInput>(event);
  const data = await createRuntimeProductTypeAdminService().saveProductType({
    ...body,
    id,
  });
  return { data, issues: [] };
});
