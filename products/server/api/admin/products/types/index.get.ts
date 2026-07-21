import { defineEventHandler } from "h3";
import { createRuntimeSchemaAdminService } from "#products/server/services/schema-admin-service";
import { assertProductsAnyCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsAnyCapability(event, [
    "products:types:manage",
    "products:catalog:edit",
    "products:catalog:view",
    "products:forms:manage",
  ]);
  const data = await createRuntimeSchemaAdminService().listProductTypes();
  return { data, issues: [] };
});
