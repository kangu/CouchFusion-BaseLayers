import { describe, expect, it } from "vitest";
import {
  assertCommerceModeTransition,
  buildProductAggregate,
  type ProductAggregateInput,
} from "../app/utils/commerce-documents";

const now = "2026-07-19T15:00:00.000Z";

const input = (
  overrides: Partial<ProductAggregateInput> = {},
): ProductAggregateInput => ({
  id: "bracelet",
  productTypeId: "standard",
  commerceMode: "simple",
  name: "Bracelet",
  slug: "bracelet",
  status: "draft",
  categoryIds: [],
  values: { "field-material": "silver" },
  simpleSku: {
    code: "BRACELET",
    name: "Bracelet",
    status: "active",
    price: 129,
    currency: "RON",
    values: {},
  },
  skus: [],
  ...overrides,
});

describe("product commerce documents", () => {
  it("creates exactly one managed default SKU for a simple product", () => {
    const aggregate = buildProductAggregate(input(), now);

    expect(aggregate.product).toMatchObject({
      _id: "product:bracelet",
      commerceMode: "simple",
      createdAt: now,
      updatedAt: now,
    });
    expect(aggregate.product).not.toHaveProperty("schemaVersion");
    expect(aggregate.skus).toHaveLength(1);
    expect(aggregate.skus[0]).toMatchObject({
      _id: "product_sku:bracelet:default",
      productId: "product:bracelet",
      code: "BRACELET",
      isDefault: true,
    });
  });

  it("requires explicit uniquely identified SKUs for a variant product", () => {
    expect(() =>
      buildProductAggregate(
        input({ commerceMode: "variant", simpleSku: undefined, skus: [] }),
        now,
      ),
    ).toThrow("Variant products require at least one SKU");

    expect(() =>
      buildProductAggregate(
        input({
          commerceMode: "variant",
          simpleSku: undefined,
          skus: [
            {
              id: "silver",
              code: "BRACELET-SILVER",
              name: "Silver",
              status: "active",
              price: 129,
              currency: "RON",
              isDefault: true,
              values: {},
            },
            {
              id: "silver",
              code: "BRACELET-GOLD",
              name: "Gold",
              status: "active",
              price: 149,
              currency: "RON",
              isDefault: false,
              values: {},
            },
          ],
        }),
        now,
      ),
    ).toThrow("Variant SKU IDs must be unique");
  });

  it("preserves creation metadata and document revisions on rebuild", () => {
    const aggregate = buildProductAggregate(
      input({
        existingProduct: {
          _id: "product:bracelet",
          _rev: "2-product",
          type: "product",
          productTypeId: "standard",
          commerceMode: "simple",
          name: "Old bracelet",
          slug: "bracelet",
          status: "draft",
          categoryIds: [],
          values: {},
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        existingSkus: [
          {
            _id: "product_sku:bracelet:default",
            _rev: "4-sku",
            type: "product_sku",
            productId: "bracelet",
            code: "OLD",
            name: "Old",
            status: "active",
            price: 99,
            currency: "RON",
            isDefault: true,
            values: {},
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
      now,
    );

    expect(aggregate.product).toMatchObject({
      _rev: "2-product",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: now,
    });
    expect(aggregate.skus[0]).toMatchObject({
      _rev: "4-sku",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: now,
    });
  });

  it("guards ambiguous variant-to-simple transitions", () => {
    expect(() => assertCommerceModeTransition("variant", "simple", 2)).toThrow(
      "Variant to simple requires exactly one SKU",
    );
    expect(() => assertCommerceModeTransition("variant", "simple", 1)).not.toThrow();
    expect(() => assertCommerceModeTransition("simple", "variant", 1)).not.toThrow();
  });
});
