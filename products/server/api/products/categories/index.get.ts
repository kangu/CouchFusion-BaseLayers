import { defineEventHandler } from "h3";
import { createCategoryService } from "#products/server/services/category-service";

export default defineEventHandler(async () => {
  const data = await createCategoryService().getPublicTree();

  return { data, issues: [] };
});
