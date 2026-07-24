import { defineEventHandler } from "h3";
import { createRuntimeProductTypeAdminService } from "#products/server/services/product-type-admin-service";
import { assertProductsAnyCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsAnyCapability(event, [
    "products:types:manage",
    "products:catalog:edit",
    "products:catalog:view",
  ]);
  const data = await createRuntimeProductTypeAdminService().listProductTypes();
  return { data, issues: [] };
});
