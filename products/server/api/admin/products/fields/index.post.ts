import { defineEventHandler, readBody } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

type SaveFieldInput = Parameters<
  ReturnType<typeof createRuntimeSchemaAdminService>["saveFieldDefinition"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const body = await readBody<SaveFieldInput>(event);
  const data = await createRuntimeSchemaAdminService().saveFieldDefinition(body);
  return { data, issues: [] };
});
