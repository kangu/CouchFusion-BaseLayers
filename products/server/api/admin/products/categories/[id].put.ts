// PUT /api/admin/products/categories/:id — edit a category. Admins only.
import { createError, defineEventHandler, getRouterParam, readBody } from "#database/http";
import { categoryWithDescendants, normalizeCategory } from "../../../../../utils/product";
import {
  getCategoryDocument,
  listCategoryDocuments,
  productsValidationError,
  requireProductsAdmin,
  saveProductsDocument,
  uniqueProductsSlug,
} from "../../../../utils/products-db";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const existing = await getCategoryDocument(String(getRouterParam(event, "id")));
  if (!existing) throw createError({ statusCode: 404, statusMessage: "Category not found" });

  const { category, errors } = normalizeCategory(await readBody(event), existing);
  if (category.parentId) {
    const all = await listCategoryDocuments();
    if (!all.some((item) => item.id === category.parentId)) errors.parentId = "This parent no longer exists.";
    else if (categoryWithDescendants(all, category.id).has(category.parentId)) {
      errors.parentId = "A category cannot move under one of its own subcategories.";
    }
  }
  if (Object.keys(errors).length) throw productsValidationError(errors);

  const saved = await saveProductsDocument({
    ...category,
    slug: await uniqueProductsSlug("categories_by_slug", category.slug, existing._id),
    _id: existing._id,
    _rev: existing._rev,
    type: "product_category" as const,
  });
  return { category: saved };
});
