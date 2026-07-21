import { defineEventHandler, readBody } from "h3";
import {
  createCategoryService,
  type SaveCategoryInput,
} from "#products/server/services/category-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { withCatalogErrorNormalization } from "#products/server/utils/catalog-errors";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:categories:manage");
  const body = await readBody<SaveCategoryInput>(event);
  const data = await withCatalogErrorNormalization(() => createCategoryService().saveCategory(body));

  return { data, issues: [] };
});
