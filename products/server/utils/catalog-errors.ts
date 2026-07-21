import { createError } from "h3";
import { ProductValidationError } from "#products/server/services/catalog-service";

export const normalizeCatalogError = (cause: unknown): unknown => {
  if (cause instanceof ProductValidationError) {
    return createError({ statusCode: 422, statusMessage: "Product validation failed", data: { issues: cause.issues } });
  }
  const message = cause instanceof Error ? cause.message : "";
  const prefix = message.split(":", 1)[0];
  if (["PRODUCT_NOT_FOUND", "PRODUCT_TYPE_NOT_FOUND", "SKU_NOT_FOUND", "CATEGORY_NOT_FOUND"].includes(prefix)) {
    return createError({ statusCode: 404, statusMessage: prefix.replaceAll("_", " ").toLowerCase() });
  }
  if (["PRODUCT_CONFLICT", "SKU_CONFLICT", "PRODUCT_SLUG_CONFLICT", "SKU_CODE_CONFLICT", "COMMERCE_MODE_MISMATCH", "PRODUCT_TYPE_IN_USE", "PRODUCT_TYPE_CONTRACT_MISSING", "SIMPLE_SKU_IS_MANAGED", "CATALOG_PARTIAL_WRITE", "CATEGORY_CONFLICT", "CATEGORY_SLUG_CONFLICT", "CATEGORY_HAS_PRODUCTS", "CATEGORY_HAS_CHILDREN"].includes(prefix)) {
    return createError({ statusCode: 409, statusMessage: prefix.replaceAll("_", " ").toLowerCase() });
  }
  if (prefix === "INVALID_PRODUCT_INPUT" || prefix === "VARIANT_SKU_ID_REQUIRED") {
    return createError({ statusCode: 400, statusMessage: "Invalid product input" });
  }
  return cause;
};

export const withCatalogErrorNormalization = async <T>(action: () => Promise<T>): Promise<T> => {
  try {
    return await action();
  } catch (cause) {
    throw normalizeCatalogError(cause);
  }
};
