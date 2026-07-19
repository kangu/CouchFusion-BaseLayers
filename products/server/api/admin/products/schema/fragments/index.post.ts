import { defineEventHandler, readBody } from "h3";
import { createSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

type SaveFragmentInput = Parameters<
  ReturnType<typeof createSchemaAdminService>["saveFragment"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:schema:edit");
  const body = await readBody<SaveFragmentInput>(event);
  const data = await createSchemaAdminService().saveFragment(body);

  return { data, issues: [] };
});
