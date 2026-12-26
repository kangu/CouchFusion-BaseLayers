// POST /api/admin/products/categories — Add new category. Admins only.
import { defineEventHandler, readBody } from "#database/http";
import { categoryDocId, normalizeCategory } from "../../../../../utils/product";
import {
  getCategoryDocument,
  productsValidationError,
  requireProductsAdmin,
  saveProductsDocument,
  uniqueProductsSlug,
} from "../../../../utils/products-db";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const { category, errors } = normalizeCategory(await readBody(event));
  if (category.parentId && !(await getCategoryDocument(category.parentId))) errors.parentId = "This parent no longer exists.";
  if (Object.keys(errors).length) throw productsValidationError(errors);
  const _id = categoryDocId(category.id);
  const saved = await saveProductsDocument({
    ...category,
    slug: await uniqueProductsSlug("categories_by_slug", category.slug, _id),
    _id,
    type: "product_category" as const,
  });
  return { category: saved };
});
