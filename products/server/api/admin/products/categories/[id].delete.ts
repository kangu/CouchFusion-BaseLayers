import {
  createError,
  defineEventHandler,
  getQuery,
  getRouterParam,
} from "h3";
import { createCategoryService } from "#products/server/services/category-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:categories:manage");
  const id = getRouterParam(event, "id");
  const revision = getQuery(event).revision;
  if (!id || typeof revision !== "string") {
    throw createError({
      statusCode: 400,
      statusMessage: "Category ID and revision required",
    });
  }
  await createCategoryService().deleteCategory(id, revision);

  return { data: { id }, issues: [] };
});
