import type {
  ProductDocument,
  ProductInventoryDocument,
  ProductSkuDocument,
  ProductStatus,
} from "../types/products";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductSchemaVersionDocument,
  ProductTypeDocument,
} from "../types/schema";

export interface LegacyOrdersProductDocument {
  _id: string;
  _rev?: string;
  type: "orders_product";
  name: string;
  slug: string;
  description: string;
  priceRon: number;
  currency: "RON";
  stock: number;
  status: ProductStatus;
  tags: string[];
  image: string;
  imageImagekitTransforms: string[];
  sortOrder: number;
  featured: boolean;
  createdAt: string;
  updatedAt: string;
}

export type LegacyScaffoldDocument =
  | ProductFieldDefinitionDocument
  | ProductFormFragmentDocument
  | ProductTypeDocument
  | ProductSchemaVersionDocument;

export interface LegacyProductMapping {
  product: ProductDocument;
  sku: ProductSkuDocument;
  inventory: ProductInventoryDocument;
}

const fieldSpecs = [
  ["description", "Description", "core:textarea", "string", "one"],
  ["tags", "Tags", "core:text", "string", "many"],
  ["image", "Image", "core:image", "image", "one"],
  ["sort-order", "Sort order", "core:number", "number", "one"],
  ["featured", "Featured", "core:boolean", "boolean", "one"],
] as const;

const normalizeSlug = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "app";

const stableShortHash = (value: string): string => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};

export const legacyProductId = (legacyId: string): string =>
  `product:legacy:${encodeURIComponent(legacyId)}`;

export const legacyDefaultSkuId = (legacyId: string): string =>
  `product_sku:legacy:${encodeURIComponent(legacyId)}:default`;

export const legacyFieldId = (appSlug: string, name: string): string =>
  `legacy-${normalizeSlug(appSlug)}-${name}`;

export const createLegacyCatalogScaffold = (
  appSlug: string,
  timestamp: string,
): LegacyScaffoldDocument[] => {
  const slug = normalizeSlug(appSlug);
  const definitions: ProductFieldDefinitionDocument[] = fieldSpecs.map(
    ([name, label, rendererId, valueType, cardinality]) => ({
      _id: `product_field_definition:${legacyFieldId(slug, name)}`,
      type: "product_field_definition",
      id: legacyFieldId(slug, name),
      key: name.replaceAll("-", "_"),
      label,
      description: `Migrated from the ${appSlug} orders catalog.`,
      helpText: "",
      rendererId,
      valueType,
      cardinality,
      scope: "product",
      options: [],
      required: false,
      public: true,
      status: "active",
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
  );
  const fragmentId = `legacy-${slug}`;
  const fragment: ProductFormFragmentDocument = {
    _id: `product_form_fragment:${fragmentId}`,
    type: "product_form_fragment",
    id: fragmentId,
    name: `${appSlug} legacy form`,
    slug: fragmentId,
    status: "active",
    layout: {
      categories: [
        {
          id: `${fragmentId}-catalog`,
          title: "Legacy catalog",
          description: "Fields preserved from the previous orders catalog.",
          sections: [
            {
              id: `${fragmentId}-content`,
              title: "Content",
              description: "Storefront content and imagery.",
              placements: definitions.slice(0, 3).map((definition) => ({
                id: `placement-${definition.id}`,
                fieldId: definition.id,
                scope: "product",
                width: definition.key === "description" ? "full" : "half",
                visible: true,
              })),
            },
            {
              id: `${fragmentId}-merchandising`,
              title: "Merchandising",
              description: "Ordering and featured state.",
              placements: definitions.slice(3).map((definition) => ({
                id: `placement-${definition.id}`,
                fieldId: definition.id,
                scope: "product",
                width: "half",
                visible: true,
              })),
            },
          ],
        },
      ],
    },
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  const productType: ProductTypeDocument = {
    _id: `product_type:${fragmentId}`,
    type: "product_type",
    id: fragmentId,
    name: `${appSlug} legacy product`,
    slug: fragmentId,
    status: "active",
    commerceMode: "simple",
    fragmentIds: [fragmentId],
    localLayout: { categories: [] },
    publishedVersion: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  const schema: ProductSchemaVersionDocument = {
    _id: `product_schema_version:${fragmentId}:1`,
    type: "product_schema_version",
    productTypeId: fragmentId,
    version: 1,
    commerceMode: "simple",
    layout: structuredClone(fragment.layout),
    definitions: Object.fromEntries(
      definitions.map(({ _id: _ignoredId, _rev: _ignoredRev, ...definition }) => [
        definition.id,
        definition,
      ]),
    ),
    publishedBy: "legacy-migration",
    publishedAt: timestamp,
  };

  return [...definitions, fragment, productType, schema];
};

export const mapLegacyOrdersProduct = (
  appSlug: string,
  legacy: LegacyOrdersProductDocument,
  slug: string,
  timestamp: string,
): LegacyProductMapping => {
  const productId = legacyProductId(legacy._id);
  const skuId = legacyDefaultSkuId(legacy._id);
  const appTypeId = `legacy-${normalizeSlug(appSlug)}`;
  const shortHash = stableShortHash(legacy._id);
  const skuCode = `${legacy.slug || "legacy"}-${shortHash}`
    .replace(/[^a-z0-9-]+/gi, "-")
    .toUpperCase();
  const createdAt = legacy.createdAt || timestamp;
  const updatedAt = legacy.updatedAt || timestamp;

  return {
    product: {
      _id: productId,
      type: "product",
      productTypeId: appTypeId,
      schemaVersion: 1,
      commerceMode: "simple",
      name: legacy.name,
      slug,
      status: legacy.status,
      categoryIds: [],
      values: {
        [legacyFieldId(appSlug, "description")]: legacy.description,
        [legacyFieldId(appSlug, "tags")]: [...legacy.tags],
        [legacyFieldId(appSlug, "image")]: {
          url: legacy.image,
          transforms: [...legacy.imageImagekitTransforms],
        },
        [legacyFieldId(appSlug, "sort-order")]: legacy.sortOrder,
        [legacyFieldId(appSlug, "featured")]: legacy.featured,
      },
      legacyAliases: [legacy._id, legacy.slug],
      createdAt,
      updatedAt,
    },
    sku: {
      _id: skuId,
      type: "product_sku",
      productId,
      code: skuCode,
      name: legacy.name,
      status: legacy.status,
      price: Math.max(0, legacy.priceRon),
      currency: legacy.currency || "RON",
      isDefault: true,
      values: {},
      legacyAliases: [legacy._id, legacy.slug],
      createdAt,
      updatedAt,
    },
    inventory: {
      _id: `product_inventory:${skuId}`,
      type: "product_inventory",
      skuId,
      available: Math.max(0, Math.trunc(legacy.stock)),
      reserved: 0,
      updatedAt,
    },
  };
};
