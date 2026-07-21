import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { normalizeProductFormFragmentDeleteError } from "#products/server/utils/product-form-fragment-errors";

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
  try {
    await createRuntimeSchemaAdminService().deleteFragment(id, body.revision);
  } catch (cause) {
    throw normalizeProductFormFragmentDeleteError(cause);
  }
  return { data: { id }, issues: [] };
});
