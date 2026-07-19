import { defineEventHandler } from "h3";
import { createSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:schema:edit");
  const data = await createSchemaAdminService().listFieldDefinitions();

  return { data, issues: [] };
});
