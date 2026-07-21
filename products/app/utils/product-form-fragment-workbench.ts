import { toRaw } from "vue";
import type { ProductFormFragmentDocument } from "../types/schema";

export const chooseProductFormFragmentId = (
  fragments: ProductFormFragmentDocument[],
  preferredId?: string | null,
): string | null => {
  if (
    preferredId &&
    fragments.some((fragment) => fragment.id === preferredId)
  ) {
    return preferredId;
  }
  return fragments[0]?.id ?? null;
};

export const cloneProductFormFragmentForEditing = (
  fragment: ProductFormFragmentDocument,
): ProductFormFragmentDocument => structuredClone(toRaw(fragment));

export const canStartNewProductFormFragment = (
  draft: ProductFormFragmentDocument | null,
  saving: boolean,
  deleting: boolean,
): boolean => !draft && !saving && !deleting;
