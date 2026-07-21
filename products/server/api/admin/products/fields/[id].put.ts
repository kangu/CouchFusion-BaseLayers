import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { normalizeProductFieldSaveError } from "#products/server/utils/product-field-errors";

type SaveFieldInput = Parameters<
  ReturnType<typeof createRuntimeSchemaAdminService>["saveFieldDefinition"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: "Field ID required",
    });
  }
  const body = await readBody<SaveFieldInput>(event);
  try {
    const data = await createRuntimeSchemaAdminService()
      .saveFieldDefinition({ ...body, id });
    return { data, issues: [] };
  } catch (cause) {
    throw normalizeProductFieldSaveError(cause);
  }
});
