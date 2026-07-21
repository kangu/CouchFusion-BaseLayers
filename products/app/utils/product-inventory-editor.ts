import type { ProductInventoryDocument } from "../types/products";

export const replaceProductInventory = (
  documents: ProductInventoryDocument[],
  saved: ProductInventoryDocument,
): ProductInventoryDocument[] => {
  const index = documents.findIndex((document) => document.skuId === saved.skuId);
  if (index < 0) return [...documents, saved];
  return documents.map((document, candidate) => candidate === index ? saved : document);
};
