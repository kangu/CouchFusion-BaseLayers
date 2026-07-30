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
  id: string,
  sequence: number,
): ProductTypeDocument => {
  const name = `Product type ${sequence}`;

  return {
    _id: `product_type:${id}`,
    type: "product_type",
    id,
    name,
    slug: slugifyProductTypeName(name),
    commerceMode: "simple",
    form: { sections: [] },
    createdAt: "",
    updatedAt: "",
  };
};
