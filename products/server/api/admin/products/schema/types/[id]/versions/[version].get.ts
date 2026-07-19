import { createError, defineEventHandler, getRouterParam } from "h3";
import { getProductSchemaVersion } from "#products/server/services/schema-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:catalog:view");
  const id = getRouterParam(event, "id");
  const version = Number(getRouterParam(event, "version"));
  const data = id && Number.isInteger(version)
    ? await getProductSchemaVersion(id, version)
    : null;
  if (!data) {
    throw createError({ statusCode: 404, statusMessage: "Schema version not found" });
  }

  return { data, issues: [] };
});
