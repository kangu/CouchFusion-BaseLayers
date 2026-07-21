import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

interface DeleteFragmentBody {
  revision?: string;
}

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const id = getRouterParam(event, "id");
  const body = await readBody<DeleteFragmentBody>(event);
  if (!id || !body.revision) {
    throw createError({
      statusCode: 400,
      statusMessage: "Fragment ID and revision required",
    });
  }
  await createRuntimeSchemaAdminService().deleteFragment(id, body.revision);
  return { data: { id }, issues: [] };
});
