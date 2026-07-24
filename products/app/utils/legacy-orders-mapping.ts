import type {
  ProductDocument,
  ProductInventoryDocument,
  ProductSkuDocument,
  ProductStatus,
} from "../types/products";
import type {
  ProductCoreFieldType,
  ProductTypeDocument,
  ProductTypeField,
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

export type LegacyScaffoldDocument = ProductTypeDocument;

export interface LegacyProductMapping {
  product: ProductDocument;
  sku: ProductSkuDocument;
  inventory: ProductInventoryDocument;
}

const fieldSpecs = [
  ["description", "Description", "textarea", "full"],
  ["tags", "Tags", "multiselect", "half"],
  ["image", "Image", "image", "half"],
  ["sort-order", "Sort order", "number", "half"],
  ["featured", "Featured", "boolean", "half"],
] as const satisfies ReadonlyArray<
  readonly [
    string,
    string,
    ProductCoreFieldType,
    ProductTypeField["width"],
  ]
>;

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
  productReferences: string[] = [],
): LegacyScaffoldDocument[] => {
  const slug = normalizeSlug(appSlug);
  const fields: ProductTypeField[] = fieldSpecs.map(
    ([name, label, fieldType, width]) => ({
      id: legacyFieldId(slug, name),
      key: name.replaceAll("-", "_"),
      label,
      helpText: "",
      fieldType,
      scope: "product",
      options: [],
      required: false,
      public: true,
      width,
      visible: true,
    }),
  );
  const typeId = `legacy-${slug}`;
  const productType: ProductTypeDocument = {
    _id: `product_type:${typeId}`,
    type: "product_type",
    id: typeId,
    name: `${appSlug} legacy product`,
    slug: typeId,
    commerceMode: "simple",
    form: {
      categories: [
        {
          id: `${typeId}-catalog`,
          title: "Legacy catalog",
          description: "Fields preserved from the previous orders catalog.",
          sections: [
            {
              id: `${typeId}-content`,
              title: "Content",
              description: "Storefront content and imagery.",
              fields: fields.slice(0, 3),
            },
            {
              id: `${typeId}-merchandising`,
              title: "Merchandising",
              description: "Ordering and featured state.",
              fields: fields.slice(3),
            },
          ],
        },
      ],
    },
    productReferences: [...productReferences],
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  return [productType];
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
