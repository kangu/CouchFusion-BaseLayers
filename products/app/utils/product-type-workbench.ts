import type { ProductTypeDocument } from "../types/schema";
import { toRaw } from "vue";

export const chooseProductTypeId = (
  types: ProductTypeDocument[],
  preferredId?: string | null,
): string | null => {
  if (preferredId && types.some((type) => type.id === preferredId)) {
    return preferredId;
  }
  return types[0]?.id ?? null;
};

export const cloneProductTypeForEditing = (
  productType: ProductTypeDocument,
): ProductTypeDocument => structuredClone(toRaw(productType));

export const canStartNewProductType = (
  draft: ProductTypeDocument | null,
  saving: boolean,
  deleting: boolean,
): boolean => !draft && !saving && !deleting;
