import { defineEventHandler } from "h3";
import { assertProductsCapability } from "#products/server/utils/capabilities";
import { availableProductRendererIds } from "#products/server/utils/product-renderer-options";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:forms:manage");
  const configured = (
    useRuntimeConfig().products?.rendererIds as string[] | undefined
  ) ?? [];
  return { data: availableProductRendererIds(configured), issues: [] };
});
