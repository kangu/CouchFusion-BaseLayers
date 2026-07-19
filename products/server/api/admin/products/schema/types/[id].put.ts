import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

type SaveProductTypeInput = Parameters<
  ReturnType<typeof createSchemaAdminService>["saveProductType"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:schema:edit");
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: "Product type ID required" });
  }

  const body = await readBody<SaveProductTypeInput>(event);
  const data = await createSchemaAdminService().saveProductType({
    ...body,
    id,
  });

  return { data, issues: [] };
});
