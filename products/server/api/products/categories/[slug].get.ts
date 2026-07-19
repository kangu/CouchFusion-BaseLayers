import { createError, defineEventHandler, getRouterParam } from "h3";
import { createCategoryService } from "#products/server/services/category-service";

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, "slug");
  const data = slug
    ? await createCategoryService().getPublicCategoryBySlug(slug)
    : null;
  if (!data) {
    throw createError({ statusCode: 404, statusMessage: "Category not found" });
  }

  return { data, issues: [] };
});
