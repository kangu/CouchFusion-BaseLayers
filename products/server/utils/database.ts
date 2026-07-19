import { createError } from "h3";

export const resolveProductsDatabaseName = (prefix: unknown): string => {
  if (typeof prefix !== "string" || !prefix.trim()) {
    throw createError({
      statusCode: 500,
      statusMessage: "Server configuration error: dbLoginPrefix missing",
    });
  }

  return `${prefix}-products`;
};

export const getProductsDatabaseName = (): string => {
  const runtimeConfig = useRuntimeConfig();
  return resolveProductsDatabaseName(runtimeConfig.dbLoginPrefix);
};
