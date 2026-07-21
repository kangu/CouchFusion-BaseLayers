import { toRaw } from "vue";
import type { ProductFieldDefinitionDocument } from "../types/schema";

export const chooseProductFieldId = (
  fields: ProductFieldDefinitionDocument[],
  preferredId?: string | null,
): string | null => {
  if (preferredId && fields.some((field) => field.id === preferredId)) {
    return preferredId;
  }
  return fields[0]?.id ?? null;
};

export const cloneProductFieldForEditing = (
  field: ProductFieldDefinitionDocument,
): ProductFieldDefinitionDocument => structuredClone(toRaw(field));

export const canStartNewProductField = (
  draft: ProductFieldDefinitionDocument | null,
  saving: boolean,
  loading = false,
): boolean => !draft && !saving && !loading;
