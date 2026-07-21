import { createError } from "h3";

export const normalizeProductFieldSaveError = (cause: unknown): unknown => {
  const message = cause instanceof Error ? cause.message : "";
  if (message.startsWith("PRODUCT_FIELD_DEFINITION_CONFLICT:")) {
    return createError({
      statusCode: 409,
      statusMessage: "This field changed; reload it before saving",
    });
  }
  return cause;
};
