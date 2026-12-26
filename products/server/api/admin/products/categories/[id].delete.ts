// DELETE /api/admin/products/categories/:id — delete a category. Its subcategories move up to
// its parent and its products simply lose it (WooCommerce would file them under Uncategorized).
import { createError, defineEventHandler, getRouterParam } from "#database/http";
import {
  getCategoryDocument,
  listCategoryDocuments,
  listProductDocuments,
  removeProductsDocument,
  requireProductsAdmin,
  saveProductsDocuments,
} from "../../../../utils/products-db";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const category = await getCategoryDocument(String(getRouterParam(event, "id")));
  if (!category?._rev) throw createError({ statusCode: 404, statusMessage: "Category not found" });

  const now = new Date().toISOString();
  const [categories, products] = await Promise.all([listCategoryDocuments(), listProductDocuments()]);
  await saveProductsDocuments([
    ...categories
      .filter((child) => child.parentId === category.id)
      .map((child) => ({ ...child, parentId: category.parentId, updatedAt: now })),
    ...products
      .filter((product) => product.categoryIds.includes(category.id))
      .map((product) => ({ ...product, categoryIds: product.categoryIds.filter((id) => id !== category.id) })),
  ]);
  await removeProductsDocument(category._id, category._rev);
  return { deleted: true };
});
