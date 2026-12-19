// The product model, shared by the admin pages and the server routes.
// Field names follow WooCommerce (camelCase instead of the REST API's snake_case), so a
// WooCommerce user finds the same fields under the same names. See docs/README.md.

export type ProductStatus = "published" | "draft" | "trash";
export type ProductKind = "simple" | "variable";
export type StockStatus = "instock" | "outofstock" | "onbackorder";
/** WooCommerce tax classes: "" is Standard. The store maps each to a VAT rate when invoicing. */
export type TaxClass = "" | "reduced-rate" | "zero-rate";
export const TAX_CLASSES: readonly TaxClass[] = ["", "reduced-rate", "zero-rate"];

export interface ProductDimensions {
  length: number | null;
  width: number | null;
  height: number | null;
}

/** Color: Red | Blue. `variation` = "Used for variations", `visible` = "Visible on the product page". */
export interface ProductAttribute {
  name: string;
  options: string[];
  visible: boolean;
  variation: boolean;
}

export interface ProductVariation {
  id: string;
  enabled: boolean;
  /** Attribute name → chosen option, e.g. { Color: "Red", Size: "M" }. */
  attributes: Record<string, string>;
  sku: string;
  regularPrice: number | null;
  salePrice: number | null;
  manageStock: boolean;
  stockQuantity: number | null;
  stockStatus: StockStatus;
  weight: number | null;
  image: string;
  description: string;
}

/** WordPress-style custom field. */
export interface ProductCustomField {
  key: string;
  value: string;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  status: ProductStatus;
  productType: ProductKind;
  featured: boolean;
  /** WooCommerce "Virtual": not shipped (a course, a trip, a service). Invoiced as a service. */
  virtual: boolean;
  description: string;
  shortDescription: string;
  // General tab
  regularPrice: number | null;
  salePrice: number | null;
  /** WooCommerce "Tax class" (General tab), e.g. books at the reduced VAT rate. */
  taxClass: TaxClass;
  // Inventory tab
  sku: string;
  /** "GTIN, UPC, EAN, or ISBN" (WooCommerce 9.2+ `global_unique_id`), e.g. a book's ISBN. */
  globalUniqueId: string;
  manageStock: boolean;
  stockQuantity: number | null;
  stockStatus: StockStatus;
  // Shipping tab
  weight: number | null;
  dimensions: ProductDimensions;
  // Sidebar
  image: string;
  gallery: string[];
  categoryIds: string[];
  tags: string[];
  // Attributes and Variations tabs
  attributes: ProductAttribute[];
  variations: ProductVariation[];
  customFields: ProductCustomField[];
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

export interface ProductDocument extends Product {
  _id: string;
  _rev?: string;
  type: "product";
}

export interface ProductCategory {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  description: string;
  image: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductCategoryDocument extends ProductCategory {
  _id: string;
  _rev?: string;
  type: "product_category";
}

/** Field path → message, e.g. { "variations.0.salePrice": "…" }. */
export type ProductErrors = Record<string, string>;

export const PRODUCT_DOC_PREFIX = "product:";
export const CATEGORY_DOC_PREFIX = "product_category:";
export const productDocId = (id: string) => `${PRODUCT_DOC_PREFIX}${id}`;
export const categoryDocId = (id: string) => `${CATEGORY_DOC_PREFIX}${id}`;

/** Most variations "Generate variations" adds in one go (WooCommerce uses 50). */
export const MAX_GENERATED_VARIATIONS = 100;

export const STATUS_LABELS: Record<ProductStatus, string> = {
  published: "Published",
  draft: "Draft",
  trash: "Trash",
};

export const TAX_CLASS_LABELS: Record<TaxClass, string> = {
  "": "Standard",
  "reduced-rate": "Reduced rate",
  "zero-rate": "Zero rate",
};

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  instock: "In stock",
  outofstock: "Out of stock",
  onbackorder: "On backorder",
};

const newId = () => globalThis.crypto.randomUUID();

/** "Cămașă albă de in" → "camasa-alba-de-in". */
export const slugify = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);

/**
 * Admin search: lower case, no diacritics, so "prosti" finds "proști" and "atitia" "atîția".
 * `matchesSearch(query, ...fields)` is true for an empty query.
 */
export const searchKey = (value: string): string =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export const matchesSearch = (query: string, ...fields: Array<string | null | undefined>): boolean => {
  const needle = searchKey(query);
  return !needle || searchKey(fields.filter(Boolean).join(" ")).includes(needle);
};

export const emptyVariation = (attributes: Record<string, string> = {}): ProductVariation => ({
  id: newId(),
  enabled: true,
  attributes,
  sku: "",
  regularPrice: null,
  salePrice: null,
  manageStock: false,
  stockQuantity: null,
  stockStatus: "instock",
  weight: null,
  image: "",
  description: "",
});

export const emptyProduct = (): Product => {
  const now = new Date().toISOString();
  return {
    id: newId(),
    name: "",
    slug: "",
    status: "draft",
    productType: "simple",
    featured: false,
    virtual: false,
    description: "",
    shortDescription: "",
    regularPrice: null,
    salePrice: null,
    taxClass: "",
    sku: "",
    globalUniqueId: "",
    manageStock: false,
    stockQuantity: null,
    stockStatus: "instock",
    weight: null,
    dimensions: { length: null, width: null, height: null },
    image: "",
    gallery: [],
    categoryIds: [],
    tags: [],
    attributes: [],
    variations: [],
    customFields: [],
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
  };
};

// --- Normalising and checking what the editor sends ---------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

const text = (value: unknown, max = 500): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const html = (value: unknown): string =>
  typeof value === "string" ? value.slice(0, 100_000) : "";

/** Empty input → null; anything else must be a finite number ≥ 0. */
const amount = (value: unknown, path: string, errors: ProductErrors): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  if (!Number.isFinite(number) || number < 0) {
    errors[path] = "Enter a number of 0 or more.";
    return null;
  }
  return Math.round(number * 10000) / 10000;
};

const quantity = (value: unknown, path: string, errors: ProductErrors): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number)) {
    errors[path] = "Enter a whole number.";
    return null;
  }
  return number;
};

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

const uniqueStrings = (value: unknown, max = 200): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value) {
    const clean = text(item, max);
    if (clean) seen.add(clean);
  }
  return [...seen];
};

const checkPrices = (
  regular: number | null,
  sale: number | null,
  path: string,
  errors: ProductErrors,
) => {
  if (sale === null) return;
  if (regular === null) errors[`${path}salePrice`] = "Set a regular price first.";
  else if (sale >= regular) errors[`${path}salePrice`] = "The sale price must be lower than the regular price.";
};

/** With "Manage stock?" on, the stock status follows the quantity (as in WooCommerce). */
const stockStatusFor = (manageStock: boolean, stockQuantity: number | null, chosen: StockStatus): StockStatus => {
  if (!manageStock) return chosen;
  if ((stockQuantity ?? 0) > 0) return "instock";
  return chosen === "onbackorder" ? "onbackorder" : "outofstock";
};

/** GTIN / UPC / EAN / ISBN: digits with optional dashes or spaces (ISBN-10 may end in X). */
const globalUniqueId = (value: unknown, errors: ProductErrors): string => {
  const clean = text(value, 50);
  if (clean && !/^[0-9][0-9 -]*[0-9Xx]$/.test(clean)) {
    errors.globalUniqueId = "Use digits (dashes allowed), e.g. 978-606-40-3196-9.";
  }
  return clean;
};

const STOCK_STATUSES = ["instock", "outofstock", "onbackorder"] as const;

const normalizeAttributes = (value: unknown, errors: ProductErrors): ProductAttribute[] => {
  if (!Array.isArray(value)) return [];
  const names = new Set<string>();
  const attributes: ProductAttribute[] = [];
  value.forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const name = text(raw.name, 100);
    const options = uniqueStrings(raw.options, 100);
    if (!name && !options.length) return; // an empty row the user never filled in
    if (!name) errors[`attributes.${index}.name`] = "Give the attribute a name.";
    else if (names.has(name.toLowerCase())) errors[`attributes.${index}.name`] = "Two attributes have this name.";
    if (!options.length) errors[`attributes.${index}.options`] = "Add at least one value.";
    names.add(name.toLowerCase());
    attributes.push({ name, options, visible: raw.visible !== false, variation: raw.variation === true });
  });
  return attributes;
};

const normalizeVariations = (
  value: unknown,
  attributes: ProductAttribute[],
  errors: ProductErrors,
): ProductVariation[] => {
  if (!Array.isArray(value)) return [];
  const variationAttributes = attributes.filter((attribute) => attribute.variation);
  const seen = new Set<string>();
  return value.filter(isRecord).map((raw, index) => {
    const path = `variations.${index}.`;
    const rawAttributes = isRecord(raw.attributes) ? raw.attributes : {};
    const chosen: Record<string, string> = {};
    for (const attribute of variationAttributes) {
      const option = text(rawAttributes[attribute.name], 100);
      if (!attribute.options.includes(option)) {
        errors[`${path}attributes`] = `Choose a ${attribute.name} value.`;
      }
      chosen[attribute.name] = option;
    }
    const combination = JSON.stringify(variationAttributes.map((attribute) => chosen[attribute.name]));
    if (variationAttributes.length && seen.has(combination)) {
      errors[`${path}attributes`] = "Another variation has the same values.";
    }
    seen.add(combination);

    const regularPrice = amount(raw.regularPrice, `${path}regularPrice`, errors);
    const salePrice = amount(raw.salePrice, `${path}salePrice`, errors);
    checkPrices(regularPrice, salePrice, path, errors);
    const manageStock = raw.manageStock === true;
    const stockQuantity = manageStock ? quantity(raw.stockQuantity, `${path}stockQuantity`, errors) : null;
    const enabled = raw.enabled !== false;
    if (enabled && regularPrice === null) errors[`${path}regularPrice`] = "An enabled variation needs a price.";

    return {
      id: text(raw.id, 100) || newId(),
      enabled,
      attributes: chosen,
      sku: text(raw.sku, 100),
      regularPrice,
      salePrice,
      manageStock,
      stockQuantity,
      stockStatus: stockStatusFor(manageStock, stockQuantity, oneOf(raw.stockStatus, STOCK_STATUSES, "instock")),
      weight: amount(raw.weight, `${path}weight`, errors),
      image: text(raw.image, 2000),
      description: text(raw.description, 5000),
    };
  });
};

/**
 * Cleans up what the editor sent and lists the problems. Server-only rules (unique slug and
 * SKU) are checked by the routes. `previous` is the stored product, if any.
 */
export const normalizeProduct = (
  input: unknown,
  previous?: Pick<Product, "id" | "createdAt" | "publishedAt"> | null,
  now: string = new Date().toISOString(),
): { product: Product; errors: ProductErrors } => {
  const raw = isRecord(input) ? input : {};
  const errors: ProductErrors = {};

  const name = text(raw.name, 300);
  if (!name) errors.name = "Give the product a name.";
  const slug = slugify(text(raw.slug, 200) || name);

  const productType = oneOf(raw.productType, ["simple", "variable"] as const, "simple");
  const status = oneOf(raw.status, ["published", "draft", "trash"] as const, "draft");
  const isVariable = productType === "variable";

  const regularPrice = isVariable ? null : amount(raw.regularPrice, "regularPrice", errors);
  const salePrice = isVariable ? null : amount(raw.salePrice, "salePrice", errors);
  checkPrices(regularPrice, salePrice, "", errors);

  const manageStock = raw.manageStock === true;
  const stockQuantity = manageStock ? quantity(raw.stockQuantity, "stockQuantity", errors) : null;
  const dimensions = isRecord(raw.dimensions) ? raw.dimensions : {};

  const attributes = normalizeAttributes(raw.attributes, errors);
  const variations = isVariable ? normalizeVariations(raw.variations, attributes, errors) : [];
  if (isVariable && !attributes.some((attribute) => attribute.variation)) {
    errors.attributes = "A variable product needs at least one attribute marked “Used for variations”.";
  }

  const customFields = Array.isArray(raw.customFields)
    ? raw.customFields
        .filter(isRecord)
        .map((field) => ({ key: text(field.key, 200), value: text(field.value, 5000) }))
        .filter((field) => field.key)
    : [];

  const id = previous?.id ?? (text(raw.id, 100) || newId());
  const publishedAt = status === "published" ? previous?.publishedAt ?? now : previous?.publishedAt ?? null;

  return {
    errors,
    product: {
      id,
      name,
      slug,
      status,
      productType,
      featured: raw.featured === true,
      virtual: raw.virtual === true,
      description: html(raw.description),
      shortDescription: html(raw.shortDescription),
      regularPrice,
      salePrice,
      taxClass: oneOf(raw.taxClass, TAX_CLASSES, ""),
      sku: text(raw.sku, 100),
      globalUniqueId: globalUniqueId(raw.globalUniqueId, errors),
      manageStock,
      stockQuantity,
      stockStatus: stockStatusFor(manageStock, stockQuantity, oneOf(raw.stockStatus, STOCK_STATUSES, "instock")),
      weight: amount(raw.weight, "weight", errors),
      dimensions: {
        length: amount(dimensions.length, "dimensions.length", errors),
        width: amount(dimensions.width, "dimensions.width", errors),
        height: amount(dimensions.height, "dimensions.height", errors),
      },
      image: text(raw.image, 2000),
      gallery: uniqueStrings(raw.gallery, 2000),
      categoryIds: uniqueStrings(raw.categoryIds, 100),
      tags: uniqueStrings(raw.tags, 100),
      attributes,
      variations,
      customFields,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      publishedAt,
    },
  };
};

/** Every SKU the product uses: its own and its variations'. */
export const productSkus = (product: Pick<Product, "sku" | "variations" | "productType">): string[] =>
  [product.sku, ...(product.productType === "variable" ? product.variations.map((variation) => variation.sku) : [])]
    .filter(Boolean);

// --- Variations ---------------------------------------------------------------------------

const combinationKey = (attributes: ProductAttribute[], values: Record<string, string>) =>
  JSON.stringify(attributes.map((attribute) => values[attribute.name] ?? ""));

/**
 * "Generate variations": every combination of the attributes used for variations that the
 * product does not have yet, up to MAX_GENERATED_VARIATIONS.
 */
export const missingVariations = (
  attributes: ProductAttribute[],
  existing: ProductVariation[],
): ProductVariation[] => {
  const used = attributes.filter((attribute) => attribute.variation && attribute.name && attribute.options.length);
  if (!used.length) return [];
  const have = new Set(existing.map((variation) => combinationKey(used, variation.attributes)));
  let combinations: Array<Record<string, string>> = [{}];
  for (const attribute of used) {
    combinations = combinations.flatMap((combination) =>
      attribute.options.map((option) => ({ ...combination, [attribute.name]: option })),
    );
  }
  return combinations
    .filter((combination) => !have.has(combinationKey(used, combination)))
    .slice(0, MAX_GENERATED_VARIATIONS)
    .map((combination) => emptyVariation(combination));
};

export const variationLabel = (variation: Pick<ProductVariation, "attributes">): string =>
  Object.values(variation.attributes).filter(Boolean).join(" / ") || "Any";

// --- What the list shows -------------------------------------------------------------------

export interface PriceSummary {
  regular: number | null;
  sale: number | null;
  /** Variable products: lowest and highest current price of the enabled variations. */
  min: number | null;
  max: number | null;
}

const currentPrice = (item: { regularPrice: number | null; salePrice: number | null }) =>
  item.salePrice ?? item.regularPrice;

export const priceSummary = (product: Product): PriceSummary => {
  if (product.productType === "simple") {
    return { regular: product.regularPrice, sale: product.salePrice, min: null, max: null };
  }
  const prices = product.variations
    .filter((variation) => variation.enabled)
    .map(currentPrice)
    .filter((price): price is number => price !== null);
  return {
    regular: null,
    sale: null,
    min: prices.length ? Math.min(...prices) : null,
    max: prices.length ? Math.max(...prices) : null,
  };
};

export const stockSummary = (product: Product): { status: StockStatus; quantity: number | null } => {
  if (product.productType === "simple" || !product.variations.length) {
    return { status: product.stockStatus, quantity: product.manageStock ? product.stockQuantity : null };
  }
  const enabled = product.variations.filter((variation) => variation.enabled);
  const status: StockStatus = enabled.some((variation) => variation.stockStatus === "instock")
    ? "instock"
    : enabled.some((variation) => variation.stockStatus === "onbackorder")
      ? "onbackorder"
      : "outofstock";
  const managed = enabled.filter((variation) => variation.manageStock);
  const quantity = managed.length
    ? managed.reduce((sum, variation) => sum + (variation.stockQuantity ?? 0), 0)
    : null;
  return { status, quantity };
};

export const formatMoney = (value: number | null, currency: string, locale = "en-GB"): string => {
  if (value === null) return "—";
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
};

// --- Categories ----------------------------------------------------------------------------

export const normalizeCategory = (
  input: unknown,
  previous?: Pick<ProductCategory, "id" | "createdAt"> | null,
  now: string = new Date().toISOString(),
): { category: ProductCategory; errors: ProductErrors } => {
  const raw = isRecord(input) ? input : {};
  const errors: ProductErrors = {};
  const name = text(raw.name, 200);
  if (!name) errors.name = "Give the category a name.";
  const id = previous?.id ?? newId();
  const parentId = text(raw.parentId, 100) || null;
  if (parentId === id) errors.parentId = "A category cannot be its own parent.";
  return {
    errors,
    category: {
      id,
      name,
      slug: slugify(text(raw.slug, 200) || name),
      parentId,
      description: text(raw.description, 5000),
      image: text(raw.image, 2000),
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    },
  };
};

/** Categories in tree order, each with its depth (for the "— Child" indent). */
export const categoryTree = <T extends Pick<ProductCategory, "id" | "name" | "parentId">>(
  categories: T[],
): Array<T & { depth: number }> => {
  const ids = new Set(categories.map((category) => category.id));
  const children = new Map<string | null, T[]>();
  for (const category of categories) {
    const parent = category.parentId && ids.has(category.parentId) ? category.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), category]);
  }
  const result: Array<T & { depth: number }> = [];
  const visit = (parent: string | null, depth: number) => {
    for (const category of (children.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
      if (result.some((item) => item.id === category.id)) continue;
      result.push({ ...category, depth });
      visit(category.id, depth + 1);
    }
  };
  visit(null, 0);
  return result;
};

/** The ids of a category and everything below it (a category cannot move under these). */
export const categoryWithDescendants = (
  categories: Array<Pick<ProductCategory, "id" | "parentId">>,
  id: string,
): Set<string> => {
  const result = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const category of categories) {
      if (category.parentId && result.has(category.parentId) && !result.has(category.id)) {
        result.add(category.id);
        grew = true;
      }
    }
  }
  return result;
};
