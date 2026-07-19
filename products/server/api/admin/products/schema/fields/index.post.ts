import { defineEventHandler, readBody } from "h3";
import { createSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

type SaveFieldInput = Parameters<
  ReturnType<typeof createSchemaAdminService>["saveFieldDefinition"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:schema:edit");
  const body = await readBody<SaveFieldInput>(event);
  const data = await createSchemaAdminService().saveFieldDefinition(body);

  return { data, issues: [] };
});
