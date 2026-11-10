import { describe, expect, it } from "vitest";
import { emptyProduct, emptyVariation, type Product } from "../utils/product";
import {
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
  normalizeOrder,
  transitionLabel,
  orderTotals,
  planStockChanges,
  withStockChange,
  type OrderItem,
} from "../utils/order";

const NOW = "2026-11-10T12:00:00.000Z";

const shirt: Product = { ...emptyProduct(), id: "shirt", name: "Tricou", sku: "TRC", regularPrice: 89, salePrice: 79, manageStock: true, stockQuantity: 5 };
const mug: Product = { ...emptyProduct(), id: "mug", name: "Cană", regularPrice: 40 }; // stock not managed
const small = { ...emptyVariation({ Size: "S" }), id: "s", sku: "HAN-S", regularPrice: 149, manageStock: true, stockQuantity: 2 };
const hoodie: Product = {
  ...emptyProduct(),
  id: "hoodie",
  name: "Hanorac",
  productType: "variable",
  attributes: [{ name: "Size", options: ["S"], visible: true, variation: true }],
  variations: [small],
};
const catalog = new Map([shirt, mug, hoodie].map((product) => [product.id, product]));

const line = (patch: Partial<OrderItem>): OrderItem => ({
  id: "l1", productId: "shirt", variationId: null, name: "", sku: "", quantity: 1, price: 79, stockReduced: 0, ...patch,
});

describe("planStockChanges", () => {
  it("takes nothing while the order is pending", () => {
    const plan = planStockChanges({ status: "pending", items: [line({ quantity: 2 })] }, [], catalog);
    expect(plan.changes).toEqual([]);
    expect(plan.items[0]).toMatchObject({ stockReduced: 0, name: "Tricou", sku: "TRC" });
  });

  it("takes stock when the order moves to processing, only for managed products", () => {
    const plan = planStockChanges(
      { status: "processing", items: [line({ quantity: 2 }), line({ id: "l2", productId: "mug", quantity: 3 })] },
      [],
      catalog,
    );
    expect(plan.errors).toEqual({});
    expect(plan.changes).toEqual([{ productId: "shirt", variationId: null, name: "Tricou", sku: "TRC", delta: 2 }]);
    expect(plan.items.map((item) => item.stockReduced)).toEqual([2, 0]);
  });

  it("moves only the difference when a line changes, and gives everything back on cancel", () => {
    const stored = [line({ quantity: 2, stockReduced: 2, name: "Tricou", sku: "TRC" })];
    const more = planStockChanges({ status: "completed", items: [{ ...stored[0]!, quantity: 3 }] }, stored, catalog);
    expect(more.changes.map((change) => change.delta)).toEqual([1]);
    const cancelled = planStockChanges({ status: "cancelled", items: stored }, stored, catalog);
    expect(cancelled.changes.map((change) => change.delta)).toEqual([-2]);
    expect(cancelled.items[0]!.stockReduced).toBe(0);
    const removed = planStockChanges({ status: "processing", items: [] }, stored, catalog);
    expect(removed.changes.map((change) => change.delta)).toEqual([-2]);
  });

  it("works on variations and refuses to go below zero", () => {
    const plan = planStockChanges(
      { status: "processing", items: [line({ productId: "hoodie", variationId: "s", quantity: 3 })] },
      [],
      catalog,
    );
    expect(plan.items[0]!.name).toBe("Hanorac – S");
    expect(plan.errors["items.0.quantity"]).toMatch(/2 left of Hanorac – S \(HAN-S\)/);
  });

  it("refuses new lines for missing products but keeps old lines whose product was deleted", () => {
    const missing = planStockChanges({ status: "pending", items: [line({ productId: "gone" })] }, [], catalog);
    expect(missing.errors["items.0.productId"]).toBeTruthy();
    const old = [line({ productId: "gone", stockReduced: 1, name: "Old" })];
    const kept = planStockChanges({ status: "cancelled", items: old }, old, catalog);
    expect(kept.errors).toEqual({});
    expect(kept.changes).toEqual([]);
  });
});

describe("withStockChange", () => {
  it("updates the quantity and the stock status", () => {
    expect(withStockChange(shirt, null, 5)).toMatchObject({ stockQuantity: 0, stockStatus: "outofstock" });
    const back = withStockChange(hoodie, "s", -1).variations[0]!;
    expect(back).toMatchObject({ stockQuantity: 3, stockStatus: "instock" });
  });
});

describe("normalizeOrder", () => {
  it("checks quantities, prices and the email, and records the payment date", () => {
    const { order, errors } = normalizeOrder(
      { status: "processing", billing: { email: "nope" }, items: [{ productId: "shirt", quantity: 0, price: -1 }] },
      null,
      "RON",
      NOW,
    );
    expect(errors["billing.email"]).toBeTruthy();
    expect(errors["items.0.quantity"]).toBeTruthy();
    expect(errors["items.0.price"]).toBeTruthy();
    expect(order.currency).toBe("RON");
    expect(order.paidAt).toBe(NOW);
  });

  it("keeps a saved line's product, name and stock bookkeeping", () => {
    const previous = {
      number: 7, createdAt: NOW, paidAt: null, completedAt: null, notes: [], currency: "EUR",
      items: [line({ name: "Tricou", sku: "TRC", stockReduced: 2 })],
    };
    const { order } = normalizeOrder(
      { status: "completed", items: [{ id: "l1", productId: "mug", name: "Hacked", quantity: 4, price: 70, stockReduced: 99 }] },
      previous,
      "RON",
      NOW,
    );
    expect(order.number).toBe(7);
    expect(order.currency).toBe("EUR");
    expect(order.items[0]).toMatchObject({ productId: "shirt", name: "Tricou", quantity: 4, price: 70, stockReduced: 2 });
    expect(order.completedAt).toBe(NOW);
  });

  it("adds up the totals", () => {
    expect(orderTotals({ items: [line({ quantity: 2, price: 79.9 }), line({ price: 0.2 })], shippingTotal: 15 })).toEqual({
      subtotal: 160,
      shipping: 15,
      total: 175,
    });
  });
});

describe("status moves", () => {
  it("offers a labelled move out of every status, never to itself", () => {
    for (const from of ORDER_STATUSES) {
      expect(ORDER_TRANSITIONS[from].length).toBeGreaterThan(0);
      expect(ORDER_TRANSITIONS[from]).not.toContain(from);
      for (const to of ORDER_TRANSITIONS[from]) expect(transitionLabel(from, to)).toMatch(/^[A-Z]/);
    }
    expect(transitionLabel("pending", "processing")).toBe("Mark as paid");
    expect(transitionLabel("on-hold", "processing")).toBe("Resume processing");
  });
});
