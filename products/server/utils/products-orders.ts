// Orders storage and the stock bookkeeping that goes with them. Orders live in the products
// database next to the products they sell: `order:<number>` documents.
import { createError, useRuntimeConfig } from "#database/http";
import { getAllDocs, getDocument, putDocument } from "#database/utils/couchdb";
import { type ProductDocument } from "../../utils/product";
import {
  ORDER_DOC_PREFIX,
  ORDER_STATUS_LABELS,
  normalizeOrder,
  orderDocId,
  orderNote,
  planStockChanges,
  sellableTarget,
  withStockChange,
  type OrderDocument,
  type OrderNote,
  type StockChange,
} from "../../utils/order";
import {
  ensureProductsDatabase,
  getProductDocument,
  productsValidationError,
  saveProductsDocument,
} from "./products-db";

const isConflict = (error: unknown) =>
  (error as { statusCode?: number })?.statusCode === 409 ||
  (error instanceof Error && /CouchDB error: conflict/.test(error.message));

export const listOrderDocuments = async (): Promise<OrderDocument[]> => {
  const db = await ensureProductsDatabase();
  const response = await getAllDocs(db, { startkey: ORDER_DOC_PREFIX, endkey: `${ORDER_DOC_PREFIX}￰`, include_docs: true });
  return (response?.rows ?? [])
    .map((row) => row.doc as OrderDocument | undefined)
    .filter((doc): doc is OrderDocument => doc?.type === "order");
};

export const getOrderDocument = async (number: number): Promise<OrderDocument | null> => {
  if (!Number.isInteger(number) || number < 1) return null;
  const doc = await getDocument<OrderDocument>(await ensureProductsDatabase(), orderDocId(number));
  return doc?.type === "order" ? doc : null;
};

/** Moves one product's stock for its changes (sign -1 undoes them). Returns the note lines. */
const applyProductStock = async (productId: string, productChanges: StockChange[], sign: 1 | -1): Promise<string[]> => {
  // Another save may change the same product at the same time: reload and retry.
  for (let attempt = 0; ; attempt += 1) {
    const fresh = await getProductDocument(productId);
    if (!fresh) return []; // deleted in the meantime: nothing to change
    let next: ProductDocument = fresh;
    const lines: string[] = [];
    for (const change of productChanges) {
      const delta = change.delta * sign;
      const before = sellableTarget(next, change.variationId);
      if (!before?.manageStock) continue;
      if (delta > 0 && (before.stockQuantity ?? 0) - delta < 0) {
        throw createError({
          statusCode: 409,
          statusMessage: `Not enough stock left of ${change.name}: someone else just took it. Reload and try again.`,
        });
      }
      next = withStockChange(next, change.variationId, delta);
      const after = sellableTarget(next, change.variationId)!;
      const label = `${change.name}${change.sku ? ` (${change.sku})` : ""}`;
      lines.push(`${delta > 0 ? "Stock reduced" : "Stock restored"}: ${label} ${before.stockQuantity ?? 0} → ${after.stockQuantity}`);
    }
    try {
      if (lines.length) await saveProductsDocument(next);
      return lines;
    } catch (error) {
      if (!isConflict(error) || attempt >= 4) throw error;
    }
  }
};

const groupByProduct = (changes: StockChange[]) => {
  const byProduct = new Map<string, StockChange[]>();
  for (const change of changes) byProduct.set(change.productId, [...(byProduct.get(change.productId) ?? []), change]);
  return byProduct;
};

/** Undoes stock changes that were applied (best effort, logged when it fails). */
const undoStockChanges = async (changes: StockChange[]) => {
  for (const [productId, productChanges] of groupByProduct(changes)) {
    await applyProductStock(productId, productChanges, -1).catch((error) =>
      console.error(`[products] could not undo a stock change on product ${productId}`, error),
    );
  }
};

/** Applies the stock changes product by product; if one fails, the ones already done are undone. */
const applyStockChanges = async (changes: StockChange[]): Promise<string[]> => {
  const notes: string[] = [];
  const done: StockChange[] = [];
  try {
    for (const [productId, productChanges] of groupByProduct(changes)) {
      notes.push(...(await applyProductStock(productId, productChanges, 1)));
      done.push(...productChanges);
    }
  } catch (error) {
    await undoStockChanges(done);
    throw error;
  }
  return notes;
};

const nextOrderNumber = async () => {
  const orders = await listOrderDocuments();
  return orders.reduce((max, order) => Math.max(max, order.number), 0) + 1;
};

/**
 * Create (existing = null) or update an order: check it, move stock, store it with notes about
 * what changed. If storing the order fails, the stock change is undone.
 */
export const saveOrderFromBody = async (body: unknown, existing: OrderDocument | null): Promise<OrderDocument> => {
  const currency = String(useRuntimeConfig().public.products?.currency ?? "EUR");
  const { order, errors } = normalizeOrder(body, existing, currency);
  if (Object.keys(errors).length) throw productsValidationError(errors);

  const rev = (body as { _rev?: unknown } | null)?._rev;
  if (existing && rev !== existing._rev) {
    throw createError({
      statusCode: 409,
      statusMessage: "Someone else saved this order in the meantime. Reload the page to see their changes.",
    });
  }

  const productIds = new Set([...order.items, ...(existing?.items ?? [])].map((item) => item.productId));
  const products = new Map<string, ProductDocument>();
  await Promise.all(
    [...productIds].map(async (id) => {
      const product = await getProductDocument(id);
      if (product) products.set(id, product);
    }),
  );

  const plan = planStockChanges(order, existing?.items ?? [], products);
  if (Object.keys(plan.errors).length) throw productsValidationError(plan.errors);

  const now = order.updatedAt;
  const notes: OrderNote[] = [...order.notes];
  if (!existing) notes.push(orderNote(`Order created as ${ORDER_STATUS_LABELS[order.status]}.`, true, now));
  else if (existing.status !== order.status) {
    notes.push(orderNote(`Order status changed from ${ORDER_STATUS_LABELS[existing.status]} to ${ORDER_STATUS_LABELS[order.status]}.`, true, now));
  }
  const typed = typeof (body as { newNote?: unknown })?.newNote === "string" ? (body as { newNote: string }).newNote.trim() : "";
  if (typed) notes.push(orderNote(typed.slice(0, 5000), false, now));

  const stockNotes = await applyStockChanges(plan.changes);
  notes.push(...stockNotes.map((text) => orderNote(text, true, now)));

  const build = (number: number): OrderDocument => ({
    ...order,
    number,
    items: plan.items,
    notes,
    _id: orderDocId(number),
    ...(existing?._rev ? { _rev: existing._rev } : {}),
    type: "order",
  });

  try {
    if (existing) return await saveProductsDocument(build(existing.number));
    // New order: the next free number. Two orders created at once both try it; the second retries.
    let number = await nextOrderNumber();
    for (let attempt = 0; ; attempt += 1) {
      try {
        const document = build(number);
        const result = await putDocument(await ensureProductsDatabase(), document);
        return { ...document, _rev: result.rev };
      } catch (error) {
        if (!isConflict(error) || attempt >= 9) throw error;
        number += 1;
      }
    }
  } catch (error) {
    await undoStockChanges(plan.changes);
    throw error;
  }
};
