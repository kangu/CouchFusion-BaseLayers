import { createError, defineEventHandler, getRouterParam } from "h3";
import { createCatalogService } from "#products/server/services/catalog-service";

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, "slug");
  const data = slug
    ? await createCatalogService().getPublicProductBySlug(slug)
    : null;
  if (!data) {
    throw createError({ statusCode: 404, statusMessage: "Product not found" });
  }

  return { data, issues: [] };
});
