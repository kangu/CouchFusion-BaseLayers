// Orders, as in WooCommerce → Orders. Each line points at a product (and variation) of this
// layer and keeps a copy of its name, SKU and price, so the order still reads correctly after
// the product changes or is deleted.
//
// Stock follows WooCommerce: an order takes stock while it is Processing, On hold or
// Completed, and gives it back when it moves to Pending payment, Cancelled or Refunded.
// Editing the lines of an order that holds stock moves only the difference.
import { variationLabel, type Product, type StockStatus } from "./product";

export type OrderStatus = "pending" | "processing" | "on-hold" | "completed" | "cancelled" | "refunded";

export const ORDER_STATUSES: OrderStatus[] = ["pending", "processing", "on-hold", "completed", "cancelled", "refunded"];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Pending payment",
  processing: "Processing",
  "on-hold": "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

/**
 * The moves the order screen offers from each status, in the order they are shown (the usual
 * next step first). The API accepts any status; this only shapes the buttons.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["processing", "on-hold", "cancelled"],
  processing: ["completed", "on-hold", "cancelled", "refunded"],
  "on-hold": ["processing", "completed", "cancelled"],
  completed: ["refunded", "processing"],
  cancelled: ["pending"],
  refunded: ["pending"],
};

/** Button label for moving an order from one status to another (a verb and an object). */
export const transitionLabel = (from: OrderStatus, to: OrderStatus): string => {
  if (to === "processing") return from === "pending" ? "Mark as paid" : from === "on-hold" ? "Resume processing" : "Reopen order";
  if (to === "completed") return "Mark as completed";
  if (to === "on-hold") return "Put on hold";
  if (to === "cancelled") return "Cancel order";
  if (to === "refunded") return "Refund order";
  return "Reopen as pending";
};

/** Statuses in which the order's products are taken out of stock. */
export const STOCK_HOLDING_STATUSES: OrderStatus[] = ["processing", "on-hold", "completed"];
export const holdsStock = (status: OrderStatus) => STOCK_HOLDING_STATUSES.includes(status);

export interface OrderAddress {
  firstName: string;
  lastName: string;
  company: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  postcode: string;
  country: string;
  email: string;
  phone: string;
}

export interface OrderItem {
  id: string;
  productId: string;
  variationId: string | null;
  /** Copied from the product when the line is added. */
  name: string;
  sku: string;
  quantity: number;
  /** Unit price. */
  price: number;
  /** How many units this line currently has out of stock (0 when stock is not managed). */
  stockReduced: number;
}

export interface OrderNote {
  id: string;
  date: string;
  text: string;
  /** Written by the system (status and stock changes) rather than typed by an admin. */
  system: boolean;
}

export interface Order {
  number: number;
  status: OrderStatus;
  currency: string;
  paymentMethod: string;
  billing: OrderAddress;
  shipping: OrderAddress;
  customerNote: string;
  items: OrderItem[];
  shippingTotal: number;
  notes: OrderNote[];
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
  completedAt: string | null;
}

export interface OrderDocument extends Order {
  _id: string;
  _rev?: string;
  type: "order";
}

export const ORDER_DOC_PREFIX = "order:";
/** Zero-padded so _all_docs lists orders in number order. */
export const orderDocId = (number: number) => `${ORDER_DOC_PREFIX}${String(number).padStart(8, "0")}`;

const newId = () => globalThis.crypto.randomUUID();

export const emptyAddress = (): OrderAddress => ({
  firstName: "",
  lastName: "",
  company: "",
  address1: "",
  address2: "",
  city: "",
  state: "",
  postcode: "",
  country: "",
  email: "",
  phone: "",
});

export const emptyOrder = (currency: string): Order => {
  const now = new Date().toISOString();
  return {
    number: 0,
    status: "pending",
    currency,
    paymentMethod: "",
    billing: emptyAddress(),
    shipping: emptyAddress(),
    customerNote: "",
    items: [],
    shippingTotal: 0,
    notes: [],
    createdAt: now,
    updatedAt: now,
    paidAt: null,
    completedAt: null,
  };
};

export const orderNote = (text: string, system = true, date = new Date().toISOString()): OrderNote => ({
  id: newId(),
  date,
  text,
  system,
});

// --- Products in orders ------------------------------------------------------------------

/** What a line sells: a simple product, or one variation of a variable product. */
export interface SellableTarget {
  name: string;
  sku: string;
  price: number | null;
  manageStock: boolean;
  stockQuantity: number | null;
  stockStatus: StockStatus;
  enabled: boolean;
}

/** The product or variation a line points at, or null when it no longer exists. */
export const sellableTarget = (product: Product | null | undefined, variationId: string | null): SellableTarget | null => {
  if (!product) return null;
  if (product.productType === "simple") {
    if (variationId) return null;
    return {
      name: product.name,
      sku: product.sku,
      price: product.salePrice ?? product.regularPrice,
      manageStock: product.manageStock,
      stockQuantity: product.stockQuantity,
      stockStatus: product.stockStatus,
      enabled: product.status !== "trash",
    };
  }
  const variation = product.variations.find((item) => item.id === variationId);
  if (!variation) return null;
  return {
    name: `${product.name} – ${variationLabel(variation)}`,
    sku: variation.sku || product.sku,
    price: variation.salePrice ?? variation.regularPrice,
    manageStock: variation.manageStock,
    stockQuantity: variation.stockQuantity,
    stockStatus: variation.stockStatus,
    enabled: variation.enabled && product.status !== "trash",
  };
};

export const targetKey = (productId: string, variationId: string | null) => `${productId}#${variationId ?? ""}`;

/** The product after its (or one variation's) stock moved by `-delta`. Stock status follows. */
export const withStockChange = <T extends Product>(product: T, variationId: string | null, delta: number): T => {
  const next = (quantity: number | null, status: StockStatus) => {
    const stockQuantity = (quantity ?? 0) - delta;
    const stockStatus: StockStatus = stockQuantity > 0 ? "instock" : status === "onbackorder" ? "onbackorder" : "outofstock";
    return { stockQuantity, stockStatus };
  };
  if (!variationId) return { ...product, ...next(product.stockQuantity, product.stockStatus) };
  return {
    ...product,
    variations: product.variations.map((variation) =>
      variation.id === variationId ? { ...variation, ...next(variation.stockQuantity, variation.stockStatus) } : variation,
    ),
  };
};

// --- Checking what the order screen sends -------------------------------------------------

export type OrderErrors = Record<string, string>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));
const text = (value: unknown, max = 500) => (typeof value === "string" ? value.trim().slice(0, max) : "");

const normalizeAddress = (value: unknown, path: string, errors: OrderErrors): OrderAddress => {
  const raw = isRecord(value) ? value : {};
  const address = Object.fromEntries(
    Object.keys(emptyAddress()).map((key) => [key, text(raw[key], key === "email" ? 254 : 300)]),
  ) as unknown as OrderAddress;
  if (address.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.email)) {
    errors[`${path}.email`] = "Enter a valid email address.";
  }
  return address;
};

const money = (value: unknown, path: string, errors: OrderErrors): number => {
  if (value === null || value === undefined || value === "") return 0;
  const number = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  if (!Number.isFinite(number) || number < 0) {
    errors[path] = "Enter an amount of 0 or more.";
    return 0;
  }
  return Math.round(number * 100) / 100;
};

/**
 * Cleans up the order the screen sent. Line names, SKUs and stock bookkeeping are filled in
 * by the server (see planStockChanges); here only the editable parts are checked.
 */
export const normalizeOrder = (
  input: unknown,
  previous: Pick<Order, "number" | "createdAt" | "paidAt" | "completedAt" | "notes" | "currency" | "items"> | null,
  defaultCurrency: string,
  now: string = new Date().toISOString(),
): { order: Order; errors: OrderErrors } => {
  const raw = isRecord(input) ? input : {};
  const errors: OrderErrors = {};
  const status = ORDER_STATUSES.includes(raw.status as OrderStatus) ? (raw.status as OrderStatus) : "pending";
  const previousItems = new Map((previous?.items ?? []).map((item) => [item.id, item]));

  const items: OrderItem[] = (Array.isArray(raw.items) ? raw.items : []).filter(isRecord).map((item, index) => {
    const path = `items.${index}`;
    const quantity = typeof item.quantity === "number" ? item.quantity : Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) errors[`${path}.quantity`] = "Enter a whole number of 1 or more.";
    const productId = text(item.productId, 100);
    if (!productId) errors[`${path}.productId`] = "Choose a product.";
    const id = text(item.id, 100) || newId();
    const known = previousItems.get(id);
    return {
      id,
      // A saved line keeps the product it was created for.
      productId: known?.productId ?? productId,
      variationId: known ? known.variationId : text(item.variationId, 100) || null,
      name: known?.name ?? text(item.name, 300),
      sku: known?.sku ?? text(item.sku, 100),
      quantity: Number.isInteger(quantity) && quantity > 0 ? quantity : 1,
      price: money(item.price, `${path}.price`, errors),
      stockReduced: known?.stockReduced ?? 0,
    };
  });

  const wasPaid = previous?.paidAt ?? null;
  return {
    errors,
    order: {
      number: previous?.number ?? 0,
      status,
      currency: previous?.currency ?? defaultCurrency,
      paymentMethod: text(raw.paymentMethod, 100),
      billing: normalizeAddress(raw.billing, "billing", errors),
      shipping: normalizeAddress(raw.shipping, "shipping", errors),
      customerNote: text(raw.customerNote, 5000),
      items,
      shippingTotal: money(raw.shippingTotal, "shippingTotal", errors),
      // Notes are only added through the server (newNote below, and system notes).
      notes: previous?.notes ?? [],
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      paidAt: wasPaid ?? (status === "processing" || status === "completed" ? now : null),
      completedAt: status === "completed" ? previous?.completedAt ?? now : previous?.completedAt ?? null,
    },
  };
};

// --- Stock ------------------------------------------------------------------------------

export interface StockChange {
  productId: string;
  variationId: string | null;
  name: string;
  sku: string;
  /** Units to take out of stock (negative: units to put back). */
  delta: number;
}

/**
 * Works out how stock must move for an order to be saved as `next`. `previousItems` are the
 * stored lines (with what each already took out of stock); `products` holds every product the
 * lines point at (missing = deleted). Returns the per-product changes, the lines with their
 * new `stockReduced`, and errors for lines that cannot be filled.
 */
export const planStockChanges = (
  next: Pick<Order, "status" | "items">,
  previousItems: OrderItem[],
  products: Map<string, Product>,
): { changes: StockChange[]; items: OrderItem[]; errors: OrderErrors } => {
  const errors: OrderErrors = {};
  const holds = holdsStock(next.status);
  const totals = new Map<string, StockChange>();
  const add = (productId: string, variationId: string | null, delta: number, name: string, sku: string) => {
    if (!delta) return;
    const key = targetKey(productId, variationId);
    const current = totals.get(key) ?? { productId, variationId, name, sku, delta: 0 };
    current.delta += delta;
    totals.set(key, current);
  };

  // What the stored lines took out comes back first…
  for (const item of previousItems) {
    if (!item.stockReduced) continue;
    const target = sellableTarget(products.get(item.productId), item.variationId);
    // A deleted product, or one whose stock is no longer managed, has nothing to give back to.
    if (target?.manageStock) add(item.productId, item.variationId, -item.stockReduced, item.name, item.sku);
  }

  // …then each line takes what it needs now.
  const items = next.items.map((item, index) => {
    const known = previousItems.some((previous) => previous.id === item.id);
    const target = sellableTarget(products.get(item.productId), item.variationId);
    if (!target) {
      // New lines must point at something that exists; old lines may outlive their product.
      if (!known) errors[`items.${index}.productId`] = "This product (or variation) no longer exists.";
      return { ...item, stockReduced: 0 };
    }
    const filled = known ? item : { ...item, name: target.name, sku: target.sku };
    if (!known && !target.enabled) errors[`items.${index}.productId`] = "This product is not available (trashed or disabled).";
    const take = holds && target.manageStock ? item.quantity : 0;
    add(item.productId, item.variationId, take, filled.name, filled.sku);
    return { ...filled, stockReduced: take };
  });

  const changes = [...totals.values()].filter((change) => change.delta !== 0);

  // Stock may not go below zero.
  for (const change of changes) {
    if (change.delta <= 0) continue;
    const target = sellableTarget(products.get(change.productId), change.variationId);
    const available = target?.stockQuantity ?? 0;
    if (available - change.delta < 0) {
      const index = next.items.findIndex(
        (item) => item.productId === change.productId && item.variationId === change.variationId,
      );
      errors[`items.${Math.max(index, 0)}.quantity`] =
        `Not enough stock: ${available} left of ${change.name}${change.sku ? ` (${change.sku})` : ""}.`;
    }
  }

  return { changes, items, errors };
};

// --- Totals -------------------------------------------------------------------------------

export const orderTotals = (order: Pick<Order, "items" | "shippingTotal">) => {
  const subtotal = Math.round(order.items.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;
  return { subtotal, shipping: order.shippingTotal, total: Math.round((subtotal + order.shippingTotal) * 100) / 100 };
};

export const customerName = (order: Pick<Order, "billing">) =>
  [order.billing.firstName, order.billing.lastName].filter(Boolean).join(" ") || order.billing.company || order.billing.email || "Guest";
