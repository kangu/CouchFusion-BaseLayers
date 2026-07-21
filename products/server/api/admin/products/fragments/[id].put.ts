import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { normalizeProductFormFragmentSaveError } from "#products/server/utils/product-form-fragment-errors";

type SaveFragmentInput = Parameters<
  ReturnType<typeof createRuntimeSchemaAdminService>["saveFragment"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: "Fragment ID required",
    });
  }
  const body = await readBody<SaveFragmentInput>(event);
  let data;
  try {
    data = await createRuntimeSchemaAdminService().saveFragment({
      ...body,
      id,
    });
  } catch (cause) {
    throw normalizeProductFormFragmentSaveError(cause);
  }
  return { data, issues: [] };
});
