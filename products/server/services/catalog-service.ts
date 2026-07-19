import {
  bulkDocs,
  getDocument,
  getView,
  type CouchDBDocument,
} from "#database/utils/couchdb";
import type {
  ProductDocument,
  ProductSkuDocument,
} from "#products/app/types/products";
import type {
  ProductFieldDefinitionDocument,
  ProductFieldDefinitionSnapshot,
  ProductSchemaVersionDocument,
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
  "schemaVersion" | "existingProduct" | "existingSkus"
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
  getPublishedSchema(
    productTypeId: string,
  ): Promise<ProductSchemaVersionDocument | null>;
  getSchema(
    productTypeId: string,
    version: number,
  ): Promise<ProductSchemaVersionDocument | null>;
  findProductBySlug(slug: string): Promise<ProductDocument | null>;
  findProductByAlias(alias: string): Promise<ProductDocument | null>;
  findSkuByCode(code: string): Promise<ProductSkuDocument | null>;
  putDocuments(
    documents: Array<ProductDocument | ProductSkuDocument>,
  ): Promise<void>;
  listProducts(query: CatalogListQuery): Promise<CatalogProductPage>;
}

export class ProductValidationError extends Error {
  readonly code = "PRODUCT_VALIDATION_FAILED";

  constructor(readonly issues: ProductValidationIssue[]) {
    super("Product validation failed");
  }
}

const invalidInput = (field: string): never => {
  throw new Error(`INVALID_PRODUCT_INPUT: ${field}`);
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
  getPublishedSchema: async (productTypeId) => {
    const databaseName = getProductsDatabaseName();
    const productType = await getDocument<ProductTypeDocument>(
      databaseName,
      `product_type:${productTypeId}`,
    );
    if (!productType?.publishedVersion) {
      return null;
    }
    return getDocument<ProductSchemaVersionDocument>(
      databaseName,
      `product_schema_version:${productTypeId}:${productType.publishedVersion}`,
    );
  },
  getSchema: async (productTypeId, version) =>
    getDocument<ProductSchemaVersionDocument>(
      getProductsDatabaseName(),
      `product_schema_version:${productTypeId}:${version}`,
    ),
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
    await bulkDocs(getProductsDatabaseName(), documents);
  },
  listProducts: async (query) => {
    const cursor = decodeCursor(query.cursor);
    const viewName = query.status
      ? "products_by_status"
      : query.productTypeId
        ? "products_by_type"
        : "products_by_updated_at";
    const prefix = query.status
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
  schema: ProductSchemaVersionDocument,
  scope: "product" | "sku",
): ProductFieldDefinitionDocument[] => {
  const placements = (schema.layout?.categories ?? []).flatMap((category) =>
    category.sections.flatMap((section) => section.placements),
  );
  if (!placements.length) {
    return Object.values(schema.definitions)
      .filter((definition) => definition.status !== "archived")
      .map((definition) => toDefinition(definition, scope));
  }

  const byField = new Map<string, ProductFieldDefinitionDocument>();
  for (const placement of placements) {
    if (!placement.visible || placement.scope !== scope) continue;
    const snapshot = schema.definitions[placement.fieldId];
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

const validateValues = (
  schema: ProductSchemaVersionDocument,
  values: Record<string, unknown>,
  scope: "product" | "sku",
): Record<string, unknown> => {
  const definitions = effectiveDefinitions(schema, scope);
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
  schemaVersion: number;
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
  schema: ProductSchemaVersionDocument,
  scope: "product" | "sku",
): Record<string, unknown> => {
  const allowed = new Set(
    effectiveDefinitions(schema, scope)
      .filter((definition) => definition.public)
      .map((definition) => definition.id),
  );

  return Object.fromEntries(
    Object.entries(values).filter(([fieldId]) => allowed.has(fieldId)),
  );
};

export const mapPublicProductAggregate = (
  aggregate: ProductAggregate,
  schema: ProductSchemaVersionDocument,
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
      values: publicValues(sku.values, schema, "sku"),
    }));

  return {
    id: aggregate.product._id.slice("product:".length),
    productTypeId: aggregate.product.productTypeId,
    schemaVersion: aggregate.product.schemaVersion,
    commerceMode: aggregate.product.commerceMode,
    name: aggregate.product.name,
    slug: aggregate.product.slug,
    categoryIds: [...aggregate.product.categoryIds],
    values: publicValues(aggregate.product.values, schema, "product"),
    skus,
    defaultSku: skus.find((sku) => sku.isDefault) ?? null,
    updatedAt: aggregate.product.updatedAt,
  };
};

export const createCatalogService = (
  persistence: CatalogPersistence = couchCatalogPersistence,
  now: () => string = () => new Date().toISOString(),
) => {
  const getProductAggregate = async (
    id: string,
  ): Promise<ProductAggregate | null> => {
    const documentId = id.startsWith("product:") ? id : `product:${id}`;
    const product = await persistence.getProduct(documentId)
      ?? await persistence.findProductByAlias(id);
    if (!product) return null;
    const skus = await persistence.getSkus(product._id);
    return { product, skus };
  };

  const getPublicProductBySlug = async (
    slug: string,
  ): Promise<PublicProductAggregate | null> => {
    const product = await persistence.findProductBySlug(slug);
    if (!product || product.status !== "active") return null;
    const [skus, schema] = await Promise.all([
      persistence.getSkus(product._id),
      persistence.getSchema(product.productTypeId, product.schemaVersion),
    ]);
    if (!schema) return null;
    return mapPublicProductAggregate({ product, skus }, schema);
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
        const [skus, schema] = await Promise.all([
          persistence.getSkus(product._id),
          persistence.getSchema(product.productTypeId, product.schemaVersion),
        ]);
        return schema
          ? mapPublicProductAggregate({ product, skus }, schema)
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
    const [existingProduct, schema] = await Promise.all([
      persistence.getProduct(documentId),
      persistence.getPublishedSchema(input.productTypeId),
    ]);
    if (existingProduct?._rev !== expectedRevision) {
      throw new Error(`PRODUCT_CONFLICT: ${input.id}`);
    }
    if (!schema) {
      throw new Error(`PUBLISHED_SCHEMA_NOT_FOUND: ${input.productTypeId}`);
    }
    if (schema.commerceMode !== input.commerceMode) {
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
      values: validateValues(schema, input.values, "product"),
      ...(input.simpleSku
        ? {
            simpleSku: {
              ...input.simpleSku,
              values: validateValues(schema, input.simpleSku.values, "sku"),
            },
          }
        : {}),
      skus: input.skus.map((sku) => ({
        ...sku,
        values: validateValues(schema, sku.values, "sku"),
      })),
    };
    const aggregate = buildProductAggregate(
      {
        ...normalizedInput,
        schemaVersion: schema.version,
        existingProduct: existingProduct ?? undefined,
        existingSkus,
      },
      now(),
    );

    await persistence.putDocuments([aggregate.product, ...aggregate.skus]);
    return aggregate;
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
      throw new Error("VARIANT_SKU_ID_REQUIRED");
    }
    const documentId = `product_sku:${productId}:${skuId}`;
    const existing = aggregate.skus.find((sku) => sku._id === documentId);
    if (existing?._rev !== expectedRevision) {
      throw new Error(`SKU_CONFLICT: ${skuId}`);
    }
    const [schema, codeMatch] = await Promise.all([
      persistence.getSchema(
        aggregate.product.productTypeId,
        aggregate.product.schemaVersion,
      ),
      persistence.findSkuByCode(input.code.trim()),
    ]);
    if (!schema) {
      throw new Error(
        `PUBLISHED_SCHEMA_NOT_FOUND: ${aggregate.product.productTypeId}`,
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
      values: validateValues(schema, input.values, "sku"),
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
    await persistence.putDocuments([document, ...demoted]);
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
    await persistence.putDocuments([archived.product, ...archived.skus]);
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
