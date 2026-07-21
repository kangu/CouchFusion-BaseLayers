import type { ProductTypeDocument } from "../types/schema";

export const chooseProductTypeId = (
  types: ProductTypeDocument[],
  preferredId?: string | null,
): string | null => {
  if (preferredId && types.some((type) => type.id === preferredId)) {
    return preferredId;
  }
  return types[0]?.id ?? null;
};
