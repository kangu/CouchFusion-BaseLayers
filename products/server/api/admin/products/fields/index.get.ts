import { defineEventHandler } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const data = await createRuntimeSchemaAdminService().listFieldDefinitions();
  return { data, issues: [] };
});
