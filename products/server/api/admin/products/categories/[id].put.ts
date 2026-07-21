import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import {
  createCategoryService,
  type SaveCategoryInput,
} from "#products/server/services/category-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { withCatalogErrorNormalization } from "#products/server/utils/catalog-errors";

interface UpdateCategoryBody {
  category: SaveCategoryInput;
  expectedRevision: string;
}

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:categories:manage");
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: "Category ID required" });
  }
  const body = await readBody<UpdateCategoryBody>(event);
  const data = await withCatalogErrorNormalization(() => createCategoryService().saveCategory(
    { ...body.category, id },
    body.expectedRevision,
  ));

  return { data, issues: [] };
});
