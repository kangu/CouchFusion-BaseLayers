import type { ProductFormFragmentDocument } from "../types/schema";

export const slugifyProductFormFragmentName = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const createProductFormFragmentDraft = (
  sequence: number,
): ProductFormFragmentDocument => {
  const id = `fragment-${sequence}`;
  const name = `Fragment ${sequence}`;

  return {
    _id: `product_form_fragment:${id}`,
    type: "product_form_fragment",
    id,
    name,
    slug: slugifyProductFormFragmentName(name),
    status: "active",
    layout: { categories: [] },
    createdAt: "",
    updatedAt: "",
  };
};
