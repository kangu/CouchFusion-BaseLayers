import { createError } from "h3";

export const normalizeProductFormFragmentDeleteError = (
  cause: unknown,
): unknown => {
  const message = cause instanceof Error ? cause.message : "";
  if (message.startsWith("PRODUCT_FORM_FRAGMENT_IN_USE:")) {
    return createError({
      statusCode: 409,
      statusMessage:
        "Remove this fragment from its product types before deleting it",
    });
  }
  if (message.startsWith("PRODUCT_FORM_FRAGMENT_CONFLICT:")) {
    return createError({
      statusCode: 409,
      statusMessage: "This fragment changed; reload it before deleting",
    });
  }
  if (message.startsWith("PRODUCT_FORM_FRAGMENT_NOT_FOUND:")) {
    return createError({
      statusCode: 404,
      statusMessage: "Form fragment not found",
    });
  }
  return cause;
};

export const normalizeProductFormFragmentSaveError = (
  cause: unknown,
): unknown => {
  const message = cause instanceof Error ? cause.message : "";
  if (message.startsWith("PRODUCT_FORM_FRAGMENT_CONFLICT:")) {
    return createError({
      statusCode: 409,
      statusMessage: "This fragment changed; reload it before saving",
    });
  }
  return cause;
};
