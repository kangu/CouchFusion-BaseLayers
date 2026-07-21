import type {
  ProductCommerceMode,
  ProductDocument,
  ProductSkuDocument,
  ProductStatus,
} from "../types/products";

export interface ProductSkuInput {
  id?: string;
  code: string;
  name: string;
  status: ProductStatus;
  price: number;
  currency: string;
  isDefault?: boolean;
  values: Record<string, unknown>;
}

export interface ProductAggregateInput {
  id: string;
  productTypeId: string;
  commerceMode: ProductCommerceMode;
  name: string;
  slug: string;
  status: ProductStatus;
  categoryIds: string[];
  values: Record<string, unknown>;
  simpleSku?: Omit<ProductSkuInput, "id" | "isDefault">;
  skus: ProductSkuInput[];
  existingProduct?: ProductDocument;
  existingSkus?: ProductSkuDocument[];
}

export interface ProductAggregate {
  product: ProductDocument;
  skus: ProductSkuDocument[];
  inventory?: import("../types/products").ProductInventoryDocument[];
}

export const assertCommerceModeTransition = (
  from: ProductCommerceMode,
  to: ProductCommerceMode,
  skuCount: number,
): void => {
  if (from === "variant" && to === "simple" && skuCount !== 1) {
    throw new Error(
      "Variant to simple requires exactly one SKU or an explicit merge migration",
    );
  }
};

const buildSkuDocument = (
  productId: string,
  skuId: string,
  input: ProductSkuInput,
  existing: ProductSkuDocument | undefined,
  timestamp: string,
): ProductSkuDocument => ({
  _id: `product_sku:${productId}:${skuId}`,
  ...(existing?._rev ? { _rev: existing._rev } : {}),
  type: "product_sku",
  productId: `product:${productId}`,
  code: input.code.trim(),
  name: input.name.trim(),
  status: input.status,
  price: input.price,
  currency: input.currency.trim().toUpperCase(),
  isDefault: Boolean(input.isDefault),
  values: { ...input.values },
  ...(existing?.legacyAliases
    ? { legacyAliases: [...existing.legacyAliases] }
    : {}),
  createdAt: existing?.createdAt ?? timestamp,
  updatedAt: timestamp,
});

const assertVariantSkuInputs = (skus: ProductSkuInput[]): void => {
  if (skus.length === 0) {
    throw new Error("Variant products require at least one SKU");
  }

  const ids = skus.map((sku) => sku.id?.trim()).filter(Boolean) as string[];
  if (ids.length !== skus.length) {
    throw new Error("Variant SKUs require an ID");
  }
  if (new Set(ids).size !== ids.length) {
    throw new Error("Variant SKU IDs must be unique");
  }

  const codes = skus.map((sku) => sku.code.trim());
  if (new Set(codes).size !== codes.length) {
    throw new Error("Variant SKU codes must be unique");
  }
  if (skus.filter((sku) => sku.isDefault).length > 1) {
    throw new Error("Variant products may have at most one default SKU");
  }
};

export const buildProductAggregate = (
  input: ProductAggregateInput,
  timestamp: string = new Date().toISOString(),
): ProductAggregate => {
  const id = input.id.trim();
  if (!id) {
    throw new Error("Product ID required");
  }

  if (input.existingProduct) {
    assertCommerceModeTransition(
      input.existingProduct.commerceMode,
      input.commerceMode,
      input.existingSkus?.length ?? 0,
    );
  }

  const product: ProductDocument = {
    _id: `product:${id}`,
    ...(input.existingProduct?._rev
      ? { _rev: input.existingProduct._rev }
      : {}),
    type: "product",
    productTypeId: input.productTypeId,
    commerceMode: input.commerceMode,
    name: input.name.trim(),
    slug: input.slug.trim(),
    status: input.status,
    categoryIds: [...input.categoryIds],
    values: { ...input.values },
    ...(input.existingProduct?.legacyAliases
      ? { legacyAliases: [...input.existingProduct.legacyAliases] }
      : {}),
    createdAt: input.existingProduct?.createdAt ?? timestamp,
    updatedAt: timestamp,
  };

  if (input.commerceMode === "simple") {
    if (!input.simpleSku) {
      throw new Error("Simple products require SKU fields");
    }
    const existing = input.existingSkus?.find((sku) => sku.isDefault);
    const sku = buildSkuDocument(
      id,
      "default",
      { ...input.simpleSku, isDefault: true },
      existing,
      timestamp,
    );
    return { product, skus: [sku] };
  }

  assertVariantSkuInputs(input.skus);
  const existingById = new Map(
    (input.existingSkus ?? []).map((sku) => [sku._id, sku]),
  );
  const hasDefault = input.skus.some((sku) => sku.isDefault);
  const skus = input.skus.map((sku, index) => {
    const skuId = sku.id!.trim();
    const documentId = `product_sku:${id}:${skuId}`;
    return buildSkuDocument(
      id,
      skuId,
      {
        ...sku,
        isDefault: hasDefault ? sku.isDefault : index === 0,
      },
      existingById.get(documentId),
      timestamp,
    );
  });

  const retainedIds = new Set(skus.map((sku) => sku._id));
  const archivedOmissions = (input.existingSkus ?? [])
    .filter((sku) => !retainedIds.has(sku._id) && sku.status !== "archived")
    .map((sku) => ({ ...sku, status: "archived" as const, isDefault: false, updatedAt: timestamp }));

  return { product, skus: [...skus, ...archivedOmissions] };
};
