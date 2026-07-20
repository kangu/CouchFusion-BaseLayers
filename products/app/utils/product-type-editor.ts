import type { ProductTypeDocument } from "../types/schema";

export const slugifyProductTypeName = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const createProductTypeDraft = (
  sequence: number,
): ProductTypeDocument => {
  const id = `product-type-${sequence}`;
  const name = `Product type ${sequence}`;

  return {
    _id: `product_type:${id}`,
    type: "product_type",
    id,
    name,
    slug: slugifyProductTypeName(name),
    commerceMode: "simple",
    fragmentIds: [],
    localLayout: { categories: [] },
    resolvedLayout: { categories: [] },
    definitions: {},
    createdAt: "",
    updatedAt: "",
  };
};
