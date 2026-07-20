import { defineEventHandler } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:types:manage");
  const data = await createRuntimeSchemaAdminService().listProductTypes();
  return { data, issues: [] };
});
