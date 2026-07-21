import {
  bulkDocs,
  CouchDBBulkDocsError,
  getDocument,
  getView,
  putDocument,
  type CouchDBDocument,
  type CouchDBBulkDocsResponse,
} from "#database/utils/couchdb";
import type {
  ProductDocument,
  ProductInventoryDocument,
  ProductSkuDocument,
} from "#products/app/types/products";
import type {
  ProductFieldDefinitionDocument,
  ProductFieldDefinitionSnapshot,
  ProductTypeDocument,
} from "#products/app/types/schema";
import {
  buildProductAggregate,
  type ProductAggregate,
  type ProductAggregateInput,
  type ProductSkuInput,
} from "#products/app/utils/commerce-documents";
import {
  validateDynamicValues,
  type ProductValidationIssue,
} from "#products/app/utils/value-validation";
import { getProductsDatabaseName } from "#products/server/utils/database";

export type SaveProductInput = Omit<
  ProductAggregateInput,
  "existingProduct" | "existingSkus"
>;

export interface CatalogListQuery {
  cursor?: string;
  limit: number;
  status?: ProductDocument["status"];
  productTypeId?: string;
}

export interface CatalogProductPage {
  items: ProductDocument[];
  nextCursor: string | null;
}

export interface CatalogPersistence {
  getProduct(id: string): Promise<ProductDocument | null>;
  getSkus(productId: string): Promise<ProductSkuDocument[]>;
  getProductType(productTypeId: string): Promise<ProductTypeDocument | null>;
  getInventory(skuId: string): Promise<ProductInventoryDocument | null>;
  claimProductType(
    productType: ProductTypeDocument,
    productId: string,
  ): Promise<ProductTypeDocument>;
  releaseProductTypeClaim(
    productType: ProductTypeDocument,
    productId: string,
  ): Promise<void>;
  findProductBySlug(slug: string): Promise<ProductDocument | null>;
  findProductByAlias(alias: string): Promise<ProductDocument | null>;
  findSkuByCode(code: string): Promise<ProductSkuDocument | null>;
  putDocuments(
    documents: Array<ProductDocument | ProductSkuDocument | ProductInventoryDocument>,
  ): Promise<CouchDBBulkDocsResponse[]>;
  listProducts(query: CatalogListQuery): Promise<CatalogProductPage>;
}

export class ProductValidationError extends Error {
  readonly code = "PRODUCT_VALIDATION_FAILED";

  constructor(readonly issues: ProductValidationIssue[]) {
    super("Product validation failed");
  }
}

const invalidInput = (field: string): never => {
  throw new ProductValidationError([{
    fieldId: field,
    code: "INVALID_STRUCTURE",
    message: `Invalid product input: ${field}`,
  }]);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

const assertStatus = (value: unknown, field: string): void => {
  if (value !== "draft" && value !== "active" && value !== "archived") {
    invalidInput(field);
  }
};

const assertSkuInput = (sku: ProductSkuInput, field: string): void => {
  if (!isRecord(sku)) invalidInput(field);
  if (typeof sku.code !== "string" || !sku.code.trim()) invalidInput(`${field}.code`);
  if (typeof sku.name !== "string" || !sku.name.trim()) invalidInput(`${field}.name`);
  assertStatus(sku.status, `${field}.status`);
  if (typeof sku.price !== "number" || !Number.isFinite(sku.price) || sku.price < 0) {
    invalidInput(`${field}.price`);
  }
  if (
    typeof sku.currency !== "string" ||
    !/^[A-Z]{3}$/.test(sku.currency.trim().toUpperCase())
  ) {
    invalidInput(`${field}.currency`);
  }
  if (!isRecord(sku.values)) invalidInput(`${field}.values`);
};

const assertSaveProductInput = (input: SaveProductInput): void => {
  if (!isRecord(input)) invalidInput("body");
  for (const field of ["id", "productTypeId", "name", "slug"] as const) {
    if (typeof input[field] !== "string" || !input[field].trim()) invalidInput(field);
  }
  assertStatus(input.status, "status");
  if (input.commerceMode !== "simple" && input.commerceMode !== "variant") {
    invalidInput("commerceMode");
  }
  if (!Array.isArray(input.categoryIds) || input.categoryIds.some((id) => typeof id !== "string")) {
    invalidInput("categoryIds");
  }
  if (!isRecord(input.values)) invalidInput("values");
  if (!Array.isArray(input.skus)) invalidInput("skus");
  if (input.commerceMode === "simple") {
    if (!input.simpleSku) invalidInput("simpleSku");
    assertSkuInput(input.simpleSku!, "simpleSku");
  } else {
    input.skus.forEach((sku, index) => assertSkuInput(sku, `skus.${index}`));
  }
};

const isProductDocument = (value: unknown): value is ProductDocument =>
  Boolean(
    value &&
      typeof value === "object" &&
      (value as { type?: unknown }).type === "product",
  );

const isSkuDocument = (value: unknown): value is ProductSkuDocument =>
  Boolean(
    value &&
      typeof value === "object" &&
      (value as { type?: unknown }).type === "product_sku",
  );

const firstViewDocument = <T>(
  rows: Array<{ doc?: CouchDBDocument }> | undefined,
  predicate: (value: unknown) => value is T,
): T | null => {
  const document = rows?.map((row) => row.doc).find(predicate) as T | undefined;
  return document ?? null;
};

const decodeCursor = (cursor: string | undefined): unknown[] | undefined => {
  if (!cursor) return undefined;
  try {
    const decoded = JSON.parse(decodeURIComponent(cursor));
    return Array.isArray(decoded) ? decoded : undefined;
  } catch {
    throw new Error("INVALID_PRODUCT_CURSOR");
  }
};

const encodeCursor = (key: unknown[]): string =>
  encodeURIComponent(JSON.stringify(key));

const couchCatalogPersistence: CatalogPersistence = {
  getProduct: async (id) =>
    getDocument<ProductDocument>(getProductsDatabaseName(), id),
  getSkus: async (productId) => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "skus_by_product",
      {
        startkey: [productId],
        endkey: [productId, {}],
        include_docs: true,
      },
    );
    return (response?.rows ?? [])
      .map((row) => row.doc)
      .filter(isSkuDocument);
  },
  getProductType: async (productTypeId) =>
    getDocument<ProductTypeDocument>(
      getProductsDatabaseName(),
      `product_type:${productTypeId}`,
    ),
  getInventory: async (skuId) =>
    getDocument<ProductInventoryDocument>(
      getProductsDatabaseName(),
      `product_inventory:${skuId}`,
    ),
  claimProductType: async (productType, productId) => {
    if (!productType._rev) {
      throw new Error(`PRODUCT_TYPE_CONFLICT: ${productType.id}`);
    }
    const document: ProductTypeDocument = {
      ...productType,
      productReferences: Array.from(
        new Set([...(productType.productReferences ?? []), productId]),
      ),
    };
    const result = await putDocument(getProductsDatabaseName(), document);
    return { ...document, ...(result.rev ? { _rev: result.rev } : {}) };
  },
  releaseProductTypeClaim: async (productType, productId) => {
    if (!productType._rev) return;
    await putDocument(getProductsDatabaseName(), {
      ...productType,
      productReferences: (productType.productReferences ?? []).filter(
        (reference) => reference !== productId,
      ),
    });
  },
  findProductBySlug: async (slug) => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "products_by_slug",
      { key: slug, include_docs: true, limit: 1 },
    );
    return firstViewDocument(response?.rows, isProductDocument);
  },
  findProductByAlias: async (alias) => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "products_by_legacy_alias",
      { key: alias, include_docs: true, limit: 1 },
    );
    return firstViewDocument(response?.rows, isProductDocument);
  },
  findSkuByCode: async (code) => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "skus_by_code",
      { key: code, include_docs: true, limit: 1 },
    );
    return firstViewDocument(response?.rows, isSkuDocument);
  },
  putDocuments: async (documents) => {
    try {
      return await bulkDocs(getProductsDatabaseName(), documents);
    } catch (cause) {
      if (cause instanceof CouchDBBulkDocsError) return cause.results;
      throw cause;
    }
  },
  listProducts: async (query) => {
    const cursor = decodeCursor(query.cursor);
    const viewName = query.status && query.productTypeId
      ? "products_by_status_and_type"
      : query.status
      ? "products_by_status"
      : query.productTypeId
        ? "products_by_type"
        : "products_by_updated_at";
    const prefix = query.status && query.productTypeId
      ? [query.status, query.productTypeId]
      : query.status
      ? [query.status]
      : query.productTypeId
        ? [query.productTypeId]
        : [];
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      viewName,
      {
        startkey: cursor ?? [...prefix, {}],
        ...(prefix.length ? { endkey: prefix } : {}),
        descending: true,
        include_docs: true,
        skip: cursor ? 1 : 0,
        limit: query.limit + 1,
      },
    );
    const rows = response?.rows ?? [];
    const pageRows = rows.slice(0, query.limit);
    const items = pageRows.map((row) => row.doc).filter(isProductDocument);
    const lastKey = pageRows.at(-1)?.key;

    return {
      items,
      nextCursor:
        rows.length > query.limit && Array.isArray(lastKey)
          ? encodeCursor(lastKey)
          : null,
    };
  },
};

const toDefinition = (
  snapshot: ProductFieldDefinitionSnapshot,
  scope: "product" | "sku",
): ProductFieldDefinitionDocument => ({
  ...snapshot,
  _id: `product_field_definition:${snapshot.id}`,
  required:
    snapshot.required &&
    (snapshot.scope === "both" || snapshot.scope === scope),
});

const effectiveDefinitions = (
  productType: ProductTypeDocument,
  scope: "product" | "sku",
): ProductFieldDefinitionDocument[] => {
  const placements = (productType.resolvedLayout?.categories ?? []).flatMap((category) =>
    category.sections.flatMap((section) => section.placements),
  );
  if (!placements.length) {
    return Object.values(productType.definitions)
      .filter((definition) => definition.status !== "archived")
      .map((definition) => toDefinition(definition, scope));
  }

  const byField = new Map<string, ProductFieldDefinitionDocument>();
  for (const placement of placements) {
    if (!placement.visible || placement.scope !== scope) continue;
    const snapshot = productType.definitions[placement.fieldId];
    if (!snapshot || snapshot.status === "archived") continue;
    byField.set(placement.fieldId, {
      ...toDefinition(snapshot, scope),
      scope,
      required: placement.required ?? snapshot.required,
      helpText: placement.helpText ?? snapshot.helpText,
    });
  }
  return Array.from(byField.values());
};

const hasCurrentTypeContract = (
  productType: ProductTypeDocument,
): boolean => Boolean(productType.resolvedLayout && productType.definitions);

const validateValues = (
  productType: ProductTypeDocument,
  values: Record<string, unknown>,
  scope: "product" | "sku",
): Record<string, unknown> => {
  const definitions = effectiveDefinitions(productType, scope);
  const result = validateDynamicValues(definitions, values, scope);
  if (!result.valid) {
    throw new ProductValidationError(result.issues);
  }
  return { ...result.unknownValues, ...result.normalizedValues };
};

export interface PublicProductSku {
  id: string;
  code: string;
  name: string;
  price: number;
  currency: string;
  isDefault: boolean;
  values: Record<string, unknown>;
}

export interface PublicProductAggregate {
  id: string;
  productTypeId: string;
  commerceMode: ProductDocument["commerceMode"];
  name: string;
  slug: string;
  categoryIds: string[];
  values: Record<string, unknown>;
  skus: PublicProductSku[];
  defaultSku: PublicProductSku | null;
  updatedAt: string;
}

const publicValues = (
  values: Record<string, unknown>,
  productType: ProductTypeDocument,
  scope: "product" | "sku",
): Record<string, unknown> => {
  const allowed = new Set(
    effectiveDefinitions(productType, scope)
      .filter((definition) => definition.public)
      .map((definition) => definition.id),
  );

  return Object.fromEntries(
    Object.entries(values).filter(([fieldId]) => allowed.has(fieldId)),
  );
};

export const mapPublicProductAggregate = (
  aggregate: ProductAggregate,
  productType: ProductTypeDocument,
): PublicProductAggregate => {
  const skus = aggregate.skus
    .filter((sku) => sku.status === "active")
    .map((sku): PublicProductSku => ({
      id: sku._id.slice("product_sku:".length),
      code: sku.code,
      name: sku.name,
      price: sku.price,
      currency: sku.currency,
      isDefault: sku.isDefault,
      values: publicValues(sku.values, productType, "sku"),
    }));

  return {
    id: aggregate.product._id.slice("product:".length),
    productTypeId: aggregate.product.productTypeId,
    commerceMode: aggregate.product.commerceMode,
    name: aggregate.product.name,
    slug: aggregate.product.slug,
    categoryIds: [...aggregate.product.categoryIds],
    values: publicValues(aggregate.product.values, productType, "product"),
    skus,
    defaultSku: skus.find((sku) => sku.isDefault) ?? null,
    updatedAt: aggregate.product.updatedAt,
  };
};

export const createCatalogService = (
  persistence: CatalogPersistence = couchCatalogPersistence,
  now: () => string = () => new Date().toISOString(),
) => {
  type WritableCatalogDocument = ProductDocument | ProductSkuDocument | ProductInventoryDocument;
  const withoutRevision = (document: WritableCatalogDocument) => {
    const { _rev: _ignored, ...value } = document;
    return value;
  };
  const persistedDocument = async (document: WritableCatalogDocument): Promise<WritableCatalogDocument | null> => {
    if (document.type === "product") return persistence.getProduct(document._id);
    if (document.type === "product_inventory") return persistence.getInventory(document.skuId);
    return (await persistence.getSkus(document.productId)).find((sku) => sku._id === document._id) ?? null;
  };
  const persistDocumentsWithRecovery = async (documents: WritableCatalogDocument[]): Promise<void> => {
    let pending = [...documents];
    for (let attempt = 0; attempt < 3 && pending.length; attempt += 1) {
      let results: CouchDBBulkDocsResponse[] = [];
      try {
        results = await persistence.putDocuments(pending);
      } catch {
        // The write outcome is unknown. Re-read each target below before retrying.
      }
      const byId = new Map(results.map((result) => [result.id, result]));
      const retry: WritableCatalogDocument[] = [];
      for (const document of pending) {
        const result = byId.get(document._id);
        if (result?.ok && result.rev) {
          document._rev = result.rev;
          continue;
        }
        const current = await persistedDocument(document);
        if (current && JSON.stringify(withoutRevision(current)) === JSON.stringify(withoutRevision(document))) {
          document._rev = current._rev;
          continue;
        }
        if (current && current._rev === document._rev) {
          retry.push(document);
          continue;
        }
        if (current) throw new Error(`CATALOG_WRITE_CONFLICT: ${document._id}`);
        retry.push(document);
      }
      pending = retry;
    }
    if (pending.length) {
      throw new Error(`CATALOG_WRITE_RECOVERY_REQUIRED: ${pending.map((document) => document._id).join(",")}`);
    }
  };

  const getProductAggregate = async (
    id: string,
  ): Promise<ProductAggregate | null> => {
    const documentId = id.startsWith("product:") ? id : `product:${id}`;
    const product = await persistence.getProduct(documentId)
      ?? await persistence.findProductByAlias(id);
    if (!product) return null;
    const skus = (await persistence.getSkus(product._id)).filter((sku) => sku.status !== "archived");
    const inventory = (await Promise.all(skus.map((sku) => persistence.getInventory(sku._id))))
      .filter((document): document is ProductInventoryDocument => Boolean(document));
    return { product, skus, inventory };
  };

  const getPublicProductBySlug = async (
    slug: string,
  ): Promise<PublicProductAggregate | null> => {
    const product = await persistence.findProductBySlug(slug);
    if (!product || product.status !== "active") return null;
    const [skus, productType] = await Promise.all([
      persistence.getSkus(product._id),
      persistence.getProductType(product.productTypeId),
    ]);
    if (!productType || !hasCurrentTypeContract(productType)) return null;
    return mapPublicProductAggregate({ product, skus }, productType);
  };

  const listProducts = (query: CatalogListQuery) =>
    persistence.listProducts({
      ...query,
      limit: Math.min(Math.max(query.limit, 1), 100),
    });

  const listPublicProducts = async (
    query: Omit<CatalogListQuery, "status">,
  ): Promise<{ items: PublicProductAggregate[]; nextCursor: string | null }> => {
    const page = await listProducts({ ...query, status: "active" });
    const items = await Promise.all(
      page.items.map(async (product) => {
        const [skus, productType] = await Promise.all([
          persistence.getSkus(product._id),
          persistence.getProductType(product.productTypeId),
        ]);
        return productType && hasCurrentTypeContract(productType)
          ? mapPublicProductAggregate({ product, skus }, productType)
          : null;
      }),
    );

    return {
      items: items.filter(
        (item): item is PublicProductAggregate => Boolean(item),
      ),
      nextCursor: page.nextCursor,
    };
  };

  const saveProduct = async (
    input: SaveProductInput,
    expectedRevision: string | undefined,
    actor: string,
  ): Promise<ProductAggregate> => {
    void actor;
    assertSaveProductInput(input);
    const documentId = `product:${input.id}`;
    const [existingProduct, productType] = await Promise.all([
      persistence.getProduct(documentId),
      persistence.getProductType(input.productTypeId),
    ]);
    if (existingProduct?._rev !== expectedRevision) {
      throw new Error(`PRODUCT_CONFLICT: ${input.id}`);
    }
    if (!productType) {
      throw new Error(`PRODUCT_TYPE_NOT_FOUND: ${input.productTypeId}`);
    }
    if (!hasCurrentTypeContract(productType)) {
      throw new Error(`PRODUCT_TYPE_CONTRACT_MISSING: ${input.productTypeId}`);
    }
    if (productType.commerceMode !== input.commerceMode) {
      throw new Error(`COMMERCE_MODE_MISMATCH: ${input.productTypeId}`);
    }

    const existingSkus = existingProduct
      ? await persistence.getSkus(documentId)
      : [];
    const slugMatch = await persistence.findProductBySlug(input.slug);
    if (slugMatch && slugMatch._id !== documentId) {
      throw new Error(`PRODUCT_SLUG_CONFLICT: ${input.slug}`);
    }

    const requestedSkus = input.commerceMode === "simple"
      ? input.simpleSku
        ? [input.simpleSku]
        : []
      : input.skus;
    for (const sku of requestedSkus) {
      const match = await persistence.findSkuByCode(sku.code.trim());
      if (match && match.productId !== documentId) {
        throw new Error(`SKU_CODE_CONFLICT: ${sku.code}`);
      }
    }

    const normalizedInput: SaveProductInput = {
      ...input,
      values: validateValues(productType, input.values, "product"),
      ...(input.simpleSku
        ? {
            simpleSku: {
              ...input.simpleSku,
              values: validateValues(productType, input.simpleSku.values, "sku"),
            },
          }
        : {}),
      skus: input.skus.map((sku) => ({
        ...sku,
        values: validateValues(productType, sku.values, "sku"),
      })),
    };
    if (normalizedInput.commerceMode === "variant") {
      const seenIds = new Set<string>();
      const seenCodes = new Set<string>();
      const issues: ProductValidationIssue[] = [];
      normalizedInput.skus.forEach((sku, index) => {
        const id = sku.id?.trim() ?? "";
        const code = sku.code.trim();
        if (!id || seenIds.has(id)) issues.push({ fieldId: `skus.${index}.id`, code: "INVALID_STRUCTURE", message: id ? "Variant SKU IDs must be unique" : "Variant SKU ID is required" });
        if (seenCodes.has(code)) issues.push({ fieldId: `skus.${index}.code`, code: "INVALID_STRUCTURE", message: "Variant SKU codes must be unique" });
        seenIds.add(id);
        seenCodes.add(code);
      });
      if (!normalizedInput.skus.length) issues.push({ fieldId: "skus", code: "INVALID_STRUCTURE", message: "Variant products require at least one SKU" });
      if (normalizedInput.skus.filter((sku) => sku.isDefault).length > 1) issues.push({ fieldId: "skus", code: "INVALID_STRUCTURE", message: "Only one default SKU is allowed" });
      if (issues.length) throw new ProductValidationError(issues);
    }
    const aggregate = buildProductAggregate(
      {
        ...normalizedInput,
        existingProduct: existingProduct ?? undefined,
        existingSkus,
      },
      now(),
    );

    const claimedType = existingProduct
      ? null
      : await persistence.claimProductType(productType, documentId);
    try {
      const sellableSkus = aggregate.skus.filter((sku) => sku.status !== "archived");
      const currentInventories = await Promise.all(
        sellableSkus.map((sku) => persistence.getInventory(sku._id)),
      );
      const newInventories: ProductInventoryDocument[] = sellableSkus
        .filter((_, index) => !currentInventories[index])
        .map((sku) => ({ _id: `product_inventory:${sku._id}`, type: "product_inventory", skuId: sku._id, available: 0, reserved: 0, reservationQuantities: {}, updatedAt: now() }));
      await persistDocumentsWithRecovery([aggregate.product, ...aggregate.skus, ...newInventories]);
      return {
        ...aggregate,
        skus: aggregate.skus.filter((sku) => sku.status !== "archived"),
        inventory: [...currentInventories.filter((document): document is ProductInventoryDocument => Boolean(document)), ...newInventories],
      };
    } catch (error) {
      if (claimedType && !await persistence.getProduct(documentId)) {
        try {
          await persistence.releaseProductTypeClaim(claimedType, documentId);
        } catch {
          // A newer claim or type update owns the latest revision; keep the
          // conservative reference instead of risking an orphan product.
        }
      }
      throw error;
    }
  };

  const saveProductSku = async (
    productId: string,
    input: ProductSkuInput,
    expectedRevision: string | undefined,
    actor: string,
  ): Promise<ProductSkuDocument> => {
    void actor;
    assertSkuInput(input, "sku");
    const aggregate = await getProductAggregate(productId);
    if (!aggregate) {
      throw new Error(`PRODUCT_NOT_FOUND: ${productId}`);
    }
    if (aggregate.product.commerceMode === "simple") {
      throw new Error(`SIMPLE_SKU_IS_MANAGED: ${productId}`);
    }
    const skuId = input.id?.trim();
    if (!skuId) {
      throw new ProductValidationError([{
        fieldId: "sku.id",
        code: "INVALID_STRUCTURE",
        message: "A standalone variant SKU ID is required",
      }]);
    }
    const documentId = `product_sku:${productId}:${skuId}`;
    const existing = aggregate.skus.find((sku) => sku._id === documentId);
    if (existing?._rev !== expectedRevision) {
      throw new Error(`SKU_CONFLICT: ${skuId}`);
    }
    const [productType, codeMatch] = await Promise.all([
      persistence.getProductType(aggregate.product.productTypeId),
      persistence.findSkuByCode(input.code.trim()),
    ]);
    if (!productType) {
      throw new Error(`PRODUCT_TYPE_NOT_FOUND: ${aggregate.product.productTypeId}`);
    }
    if (!hasCurrentTypeContract(productType)) {
      throw new Error(
        `PRODUCT_TYPE_CONTRACT_MISSING: ${aggregate.product.productTypeId}`,
      );
    }
    if (codeMatch && codeMatch._id !== documentId) {
      throw new Error(`SKU_CODE_CONFLICT: ${input.code}`);
    }

    const timestamp = now();
    const document: ProductSkuDocument = {
      _id: documentId,
      ...(existing?._rev ? { _rev: existing._rev } : {}),
      type: "product_sku",
      productId: aggregate.product._id,
      code: input.code.trim(),
      name: input.name.trim(),
      status: input.status,
      price: input.price,
      currency: input.currency.trim().toUpperCase(),
      isDefault:
        input.isDefault ??
        aggregate.skus.filter((sku) => sku.status !== "archived").length === 0,
      values: validateValues(productType, input.values, "sku"),
      ...(existing?.legacyAliases
        ? { legacyAliases: [...existing.legacyAliases] }
        : {}),
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    const demoted = document.isDefault
      ? aggregate.skus
          .filter((sku) => sku._id !== documentId && sku.isDefault)
          .map((sku) => ({ ...sku, isDefault: false, updatedAt: timestamp }))
      : [];
    const currentInventory = await persistence.getInventory(document._id);
    const inventory: ProductInventoryDocument | null = currentInventory ? null : {
      _id: `product_inventory:${document._id}`,
      type: "product_inventory",
      skuId: document._id,
      available: 0,
      reserved: 0,
      reservationQuantities: {},
      updatedAt: timestamp,
    };
    await persistDocumentsWithRecovery([document, ...demoted, ...(inventory ? [inventory] : [])]);
    return document;
  };

  const archiveProduct = async (
    id: string,
    expectedRevision: string,
    actor: string,
  ): Promise<ProductAggregate> => {
    void actor;
    const aggregate = await getProductAggregate(id);
    if (!aggregate) {
      throw new Error(`PRODUCT_NOT_FOUND: ${id}`);
    }
    if (aggregate.product._rev !== expectedRevision) {
      throw new Error(`PRODUCT_CONFLICT: ${id}`);
    }
    const timestamp = now();
    const archived: ProductAggregate = {
      product: {
        ...aggregate.product,
        status: "archived",
        updatedAt: timestamp,
      },
      skus: aggregate.skus.map((sku) => ({
        ...sku,
        status: "archived",
        updatedAt: timestamp,
      })),
    };
    await persistDocumentsWithRecovery([archived.product, ...archived.skus]);
    return archived;
  };

  return {
    archiveProduct,
    getProductAggregate,
    getPublicProductBySlug,
    listProducts,
    listPublicProducts,
    saveProduct,
    saveProductSku,
  };
};
