import { defineEventHandler, readBody } from "h3";
import { createSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

type SaveProductTypeInput = Parameters<
  ReturnType<typeof createSchemaAdminService>["saveProductType"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:schema:edit");
  const body = await readBody<SaveProductTypeInput>(event);
  const data = await createSchemaAdminService().saveProductType(body);

  return { data, issues: [] };
});
