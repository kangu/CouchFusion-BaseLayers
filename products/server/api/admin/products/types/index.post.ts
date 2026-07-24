import { defineEventHandler, readBody } from "h3";
import { createRuntimeProductTypeAdminService } from "#products/server/services/product-type-admin-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

type SaveProductTypeInput = Parameters<
  ReturnType<typeof createRuntimeProductTypeAdminService>["saveProductType"]
>[0];

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:types:manage");
  const body = await readBody<SaveProductTypeInput>(event);
  const data = await createRuntimeProductTypeAdminService().saveProductType(body);
  return { data, issues: [] };
});
