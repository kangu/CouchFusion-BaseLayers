import { defineEventHandler } from "h3";
import { createCategoryService } from "#products/server/services/category-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:catalog:view");
  const data = await createCategoryService().getTree();

  return { data, issues: [] };
});
