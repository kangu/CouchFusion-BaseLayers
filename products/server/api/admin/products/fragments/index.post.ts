import { defineEventHandler, readBody } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

type SaveFragmentInput = Parameters<
  ReturnType<typeof createRuntimeSchemaAdminService>["saveFragment"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const body = await readBody<SaveFragmentInput>(event);
  const data = await createRuntimeSchemaAdminService().saveFragment(body);
  return { data, issues: [] };
});
