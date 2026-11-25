import { describe, expect, it } from "vitest";
import {
  categoryTree,
  categoryWithDescendants,
  emptyProduct,
  missingVariations,
  normalizeCategory,
  normalizeProduct,
  priceSummary,
  slugify,
  stockSummary,
  type ProductAttribute,
  matchesSearch,
} from "../utils/product";

const NOW = "2026-11-10T10:00:00.000Z";

describe("slugify", () => {
  it("drops Romanian diacritics and punctuation", () => {
    expect(slugify("Cămașă albă — de in!")).toBe("camasa-alba-de-in");
    expect(slugify("  ")).toBe("");
  });
});

describe("normalizeProduct", () => {
  it("needs a name and makes the slug from it", () => {
    expect(normalizeProduct({}, null, NOW).errors.name).toBeTruthy();
    const { product, errors } = normalizeProduct({ name: "Tricou Proști", status: "published" }, null, NOW);
    expect(errors).toEqual({});
    expect(product.slug).toBe("tricou-prosti");
    expect(product.publishedAt).toBe(NOW);
  });

  it("keeps the first publish date and the creation date", () => {
    const previous = { id: "p1", createdAt: "2026-01-01T00:00:00.000Z", publishedAt: "2026-02-01T00:00:00.000Z" };
    const { product } = normalizeProduct({ name: "X", status: "published", id: "other" }, previous, NOW);
    expect(product.id).toBe("p1");
    expect(product.createdAt).toBe(previous.createdAt);
    expect(product.publishedAt).toBe(previous.publishedAt);
    expect(product.updatedAt).toBe(NOW);
  });

  it("checks prices like WooCommerce", () => {
    expect(normalizeProduct({ name: "X", regularPrice: "10", salePrice: "12" }).errors.salePrice).toMatch(/lower/);
    expect(normalizeProduct({ name: "X", salePrice: 5 }).errors.salePrice).toMatch(/regular price first/);
    expect(normalizeProduct({ name: "X", regularPrice: -1 }).errors.regularPrice).toBeTruthy();
    const { product } = normalizeProduct({ name: "X", regularPrice: "49,90", salePrice: "" });
    expect(product.regularPrice).toBe(49.9);
    expect(product.salePrice).toBeNull();
  });

  it("derives the stock status from the quantity when stock is managed", () => {
    expect(normalizeProduct({ name: "X", manageStock: true, stockQuantity: 3 }).product.stockStatus).toBe("instock");
    expect(normalizeProduct({ name: "X", manageStock: true, stockQuantity: 0 }).product.stockStatus).toBe("outofstock");
    const unmanaged = normalizeProduct({ name: "X", manageStock: false, stockQuantity: 9, stockStatus: "onbackorder" }).product;
    expect(unmanaged.stockQuantity).toBeNull();
    expect(unmanaged.stockStatus).toBe("onbackorder");
    expect(normalizeProduct({ name: "X", manageStock: true, stockQuantity: 1.5 }).errors.stockQuantity).toBeTruthy();
  });

  it("drops variations from a simple product and prices from a variable one", () => {
    const simple = normalizeProduct({ name: "X", productType: "simple", variations: [{ regularPrice: 1 }] }).product;
    expect(simple.variations).toEqual([]);
    const variable = normalizeProduct({
      name: "X",
      productType: "variable",
      regularPrice: 10,
      attributes: [{ name: "Size", options: ["S", "M"], variation: true }],
      variations: [{ attributes: { Size: "S" }, regularPrice: 10 }],
    });
    expect(variable.errors).toEqual({});
    expect(variable.product.regularPrice).toBeNull();
    expect(variable.product.variations).toHaveLength(1);
  });

  it("checks variations", () => {
    const { errors } = normalizeProduct({
      name: "X",
      productType: "variable",
      attributes: [{ name: "Size", options: ["S", "M"], variation: true }],
      variations: [
        { attributes: { Size: "S" }, regularPrice: 10 },
        { attributes: { Size: "S" }, regularPrice: 10 },
        { attributes: { Size: "XL" }, regularPrice: 10 },
        { attributes: { Size: "M" } },
      ],
    });
    expect(errors["variations.1.attributes"]).toMatch(/same values/);
    expect(errors["variations.2.attributes"]).toMatch(/Choose a Size/);
    expect(errors["variations.3.regularPrice"]).toMatch(/needs a price/);
  });

  it("asks a variable product for an attribute used for variations", () => {
    expect(normalizeProduct({ name: "X", productType: "variable" }).errors.attributes).toBeTruthy();
  });

  it("ignores empty attribute rows and empty custom fields, dedupes tags", () => {
    const { product, errors } = normalizeProduct({
      name: "X",
      attributes: [{ name: "", options: [] }, { name: "Material", options: ["in", "in", " bumbac "] }],
      customFields: [{ key: "", value: "x" }, { key: "care", value: "30°" }],
      tags: ["vară", "vară", " "],
    });
    expect(errors).toEqual({});
    expect(product.attributes).toEqual([{ name: "Material", options: ["in", "bumbac"], visible: true, variation: false }]);
    expect(product.customFields).toEqual([{ key: "care", value: "30°" }]);
    expect(product.tags).toEqual(["vară"]);
  });

  it("keeps the tax class and the virtual flag, defaulting to Standard and shipped", () => {
    const book = normalizeProduct({ name: "Carte", taxClass: "reduced-rate" }).product;
    expect([book.taxClass, book.virtual]).toEqual(["reduced-rate", false]);
    const course = normalizeProduct({ name: "Curs", taxClass: "luxury", virtual: true }).product;
    expect([course.taxClass, course.virtual]).toEqual(["", true]);
  });

  it("keeps a GTIN / ISBN and rejects one that is not a number", () => {
    expect(normalizeProduct({ name: "Carte", globalUniqueId: " 978-606-40-3196-9 " }).product.globalUniqueId)
      .toBe("978-606-40-3196-9");
    expect(normalizeProduct({ name: "Carte" }).product.globalUniqueId).toBe("");
    expect(normalizeProduct({ name: "Carte", globalUniqueId: "ISBN?" }).errors.globalUniqueId).toBeTruthy();
  });
});

describe("matchesSearch", () => {
  it("ignores case and Romanian diacritics", () => {
    expect(matchesSearch("prosti", "Ce ne facem cu atîția proști?")).toBe(true);
    expect(matchesSearch("ATITIA", "Ce ne facem cu atîția proști?")).toBe(true);
    expect(matchesSearch("3196-9", "Carte", "978-606-40-3196-9")).toBe(true);
    expect(matchesSearch("tricou", "Ce ne facem", "")).toBe(false);
    expect(matchesSearch("  ", "orice")).toBe(true);
  });
});

describe("missingVariations", () => {
  const attributes: ProductAttribute[] = [
    { name: "Color", options: ["Red", "Blue"], visible: true, variation: true },
    { name: "Size", options: ["S", "M", "L"], visible: true, variation: true },
    { name: "Material", options: ["Linen"], visible: true, variation: false },
  ];

  it("creates every combination of the attributes used for variations", () => {
    const created = missingVariations(attributes, []);
    expect(created).toHaveLength(6);
    expect(created[0]!.attributes).toEqual({ Color: "Red", Size: "S" });
  });

  it("skips the combinations that already exist", () => {
    const first = missingVariations(attributes, []);
    expect(missingVariations(attributes, first.slice(0, 4))).toHaveLength(2);
    expect(missingVariations(attributes, first)).toHaveLength(0);
  });
});

describe("list summaries", () => {
  it("shows a price range and the combined stock for variable products", () => {
    const product = {
      ...emptyProduct(),
      productType: "variable" as const,
      variations: [
        { ...missingVariations([{ name: "S", options: ["a"], visible: true, variation: true }], [])[0]!, regularPrice: 20, salePrice: 15, manageStock: true, stockQuantity: 2, stockStatus: "instock" as const },
        { ...missingVariations([{ name: "S", options: ["b"], visible: true, variation: true }], [])[0]!, regularPrice: 30, stockStatus: "outofstock" as const },
        { ...missingVariations([{ name: "S", options: ["c"], visible: true, variation: true }], [])[0]!, regularPrice: 5, enabled: false },
      ],
    };
    expect(priceSummary(product)).toMatchObject({ min: 15, max: 30 });
    expect(stockSummary(product)).toEqual({ status: "instock", quantity: 2 });
  });
});

describe("categories", () => {
  const categories = [
    { id: "b", name: "Books", parentId: null },
    { id: "a", name: "Apparel", parentId: null },
    { id: "t", name: "T-shirts", parentId: "a" },
    { id: "v", name: "V-neck", parentId: "t" },
    { id: "o", name: "Orphan", parentId: "missing" },
  ];

  it("orders the tree with depths and keeps orphans at the top level", () => {
    expect(categoryTree(categories).map((c) => `${c.depth}:${c.id}`)).toEqual(["0:a", "1:t", "2:v", "0:b", "0:o"]);
  });

  it("finds a category's subcategories", () => {
    expect([...categoryWithDescendants(categories, "a")].sort()).toEqual(["a", "t", "v"]);
  });

  it("rejects a category as its own parent", () => {
    const { errors } = normalizeCategory({ name: "X", parentId: "c1" }, { id: "c1", createdAt: NOW });
    expect(errors.parentId).toBeTruthy();
  });
});
