// GET /api/admin/products?status=all|published|draft|trash&search=&category=
// The All Products list, newest first, with the counts for the status tabs. Admins only.
import { defineEventHandler, getQuery } from "#database/http";
import { matchesSearch } from "../../../../utils/product";
import { listProductDocuments, requireProductsAdmin } from "../../../utils/products-db";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const query = getQuery(event);
  const status = typeof query.status === "string" ? query.status : "all";
  const search = typeof query.search === "string" ? query.search : "";
  const category = typeof query.category === "string" ? query.category : "";

  const all = await listProductDocuments();
  const counts = {
    all: all.filter((product) => product.status !== "trash").length,
    published: all.filter((product) => product.status === "published").length,
    draft: all.filter((product) => product.status === "draft").length,
    trash: all.filter((product) => product.status === "trash").length,
  };

  const products = all
    .filter((product) => (status === "all" ? product.status !== "trash" : product.status === status))
    .filter((product) => !category || product.categoryIds.includes(category))
    .filter((product) => {
      const skus = [product.sku, ...product.variations.map((variation) => variation.sku)];
      return matchesSearch(search, product.name, product.globalUniqueId, ...skus);
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    // The list does not need the long texts.
    .map(({ description: _d, shortDescription: _s, ...product }) => product);

  return { products, counts };
});
