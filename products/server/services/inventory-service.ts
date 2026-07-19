import { createHash } from "node:crypto";
import {
  getDocument,
  getView,
  putDocument,
} from "#database/utils/couchdb";
import type {
  ProductInventoryDocument,
  ProductStockReservationDocument,
  ProductStockReservationItem,
  ProductStockReservationState,
} from "#products/app/types/products";
import { getProductsDatabaseName } from "#products/server/utils/database";

export interface ReserveStockRequest {
  idempotencyKey: string;
  items: ProductStockReservationItem[];
  expiresAt: string;
}

export interface InventoryPersistence {
  getInventory(skuId: string): Promise<ProductInventoryDocument | null>;
  putInventory(document: ProductInventoryDocument): Promise<void>;
  getReservation(id: string): Promise<ProductStockReservationDocument | null>;
  putReservation(document: ProductStockReservationDocument): Promise<void>;
  listPendingExpired(at: string): Promise<ProductStockReservationDocument[]>;
}

const isReservationDocument = (
  value: unknown,
): value is ProductStockReservationDocument =>
  Boolean(
    value &&
      typeof value === "object" &&
      (value as { type?: unknown }).type === "product_stock_reservation",
  );

const couchInventoryPersistence: InventoryPersistence = {
  getInventory: async (skuId) =>
    getDocument<ProductInventoryDocument>(
      getProductsDatabaseName(),
      `product_inventory:${skuId}`,
    ),
  putInventory: async (document) => {
    await putDocument(getProductsDatabaseName(), document);
  },
  getReservation: async (id) =>
    getDocument<ProductStockReservationDocument>(getProductsDatabaseName(), id),
  putReservation: async (document) => {
    await putDocument(getProductsDatabaseName(), document);
  },
  listPendingExpired: async (at) => {
    const response = await getView(
      getProductsDatabaseName(),
      "products",
      "reservations_by_state_and_expiry",
      {
        startkey: ["pending"],
        endkey: ["pending", at, {}],
        include_docs: true,
      },
    );
    return (response?.rows ?? [])
      .map((row) => row.doc)
      .filter(isReservationDocument);
  },
};

const reservationId = (idempotencyKey: string): string =>
  `product_stock_reservation:${createHash("sha256")
    .update(idempotencyKey)
    .digest("hex")}`;

const normalizeItems = (
  items: ProductStockReservationItem[],
): ProductStockReservationItem[] => {
  const quantities = new Map<string, number>();
  for (const item of items) {
    const skuId = item.skuId.trim();
    if (!skuId || !Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error("INVALID_STOCK_RESERVATION_ITEM");
    }
    quantities.set(skuId, (quantities.get(skuId) ?? 0) + item.quantity);
  }
  if (!quantities.size) throw new Error("STOCK_RESERVATION_ITEMS_REQUIRED");
  return Array.from(quantities, ([skuId, quantity]) => ({ skuId, quantity })).sort(
    (left, right) => left.skuId.localeCompare(right.skuId),
  );
};

const sameRequest = (
  existing: ProductStockReservationDocument,
  request: ReserveStockRequest,
  items: ProductStockReservationItem[],
): boolean =>
  existing.idempotencyKey === request.idempotencyKey &&
  existing.expiresAt === request.expiresAt &&
  JSON.stringify(existing.items) === JSON.stringify(items);

const isConflict = (error: unknown): boolean =>
  error instanceof Error && error.message.toLowerCase().includes("conflict");

export const createInventoryService = (
  persistence: InventoryPersistence = couchInventoryPersistence,
  now: () => string = () => new Date().toISOString(),
) => {
  const updateInventory = async (
    skuId: string,
    mutate: (document: ProductInventoryDocument) => ProductInventoryDocument,
  ): Promise<ProductInventoryDocument> => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const current = await persistence.getInventory(skuId);
      if (!current) throw new Error(`INVENTORY_NOT_FOUND: ${skuId}`);
      const updated = mutate(current);
      try {
        await persistence.putInventory(updated);
        return updated;
      } catch (error) {
        lastError = error;
        if (!isConflict(error) || attempt === 3) throw error;
      }
    }
    throw lastError;
  };

  const compensateReservation = async (
    items: ProductStockReservationItem[],
  ): Promise<void> => {
    for (const item of [...items].reverse()) {
      await updateInventory(item.skuId, (current) => ({
        ...current,
        available: current.available + item.quantity,
        reserved: Math.max(0, current.reserved - item.quantity),
        updatedAt: now(),
      }));
    }
  };

  const reserveStock = async (
    request: ReserveStockRequest,
  ): Promise<ProductStockReservationDocument> => {
    const idempotencyKey = request.idempotencyKey.trim();
    if (!idempotencyKey) throw new Error("IDEMPOTENCY_KEY_REQUIRED");
    const items = normalizeItems(request.items);
    const id = reservationId(idempotencyKey);
    const existing = await persistence.getReservation(id);
    if (existing) {
      if (!sameRequest(existing, { ...request, idempotencyKey }, items)) {
        throw new Error(`IDEMPOTENCY_KEY_CONFLICT: ${idempotencyKey}`);
      }
      return existing;
    }

    const applied: ProductStockReservationItem[] = [];
    try {
      for (const item of items) {
        await updateInventory(item.skuId, (current) => {
          if (current.available < item.quantity) {
            throw new Error(`INSUFFICIENT_STOCK: ${item.skuId}`);
          }
          return {
            ...current,
            available: current.available - item.quantity,
            reserved: current.reserved + item.quantity,
            updatedAt: now(),
          };
        });
        applied.push(item);
      }

      const timestamp = now();
      const reservation: ProductStockReservationDocument = {
        _id: id,
        type: "product_stock_reservation",
        idempotencyKey,
        state: "pending",
        items,
        expiresAt: request.expiresAt,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await persistence.putReservation(reservation);
      return reservation;
    } catch (error) {
      await compensateReservation(applied);
      const raced = await persistence.getReservation(id);
      if (raced && sameRequest(raced, { ...request, idempotencyKey }, items)) {
        return raced;
      }
      throw error;
    }
  };

  const transitionReservation = async (
    id: string,
    state: Exclude<ProductStockReservationState, "pending">,
    metadata: { orderId?: string; reason?: string } = {},
  ): Promise<ProductStockReservationDocument> => {
    const reservation = await persistence.getReservation(id);
    if (!reservation) throw new Error(`RESERVATION_NOT_FOUND: ${id}`);
    if (reservation.state !== "pending") {
      if (
        reservation.state === state &&
        (!metadata.orderId || reservation.orderId === metadata.orderId)
      ) {
        return reservation;
      }
      throw new Error(`RESERVATION_STATE_CONFLICT: ${id}`);
    }

    const applied: ProductStockReservationItem[] = [];
    try {
      for (const item of reservation.items) {
        await updateInventory(item.skuId, (current) => {
          if (current.reserved < item.quantity) {
            throw new Error(`RESERVED_STOCK_MISMATCH: ${item.skuId}`);
          }
          return {
            ...current,
            available:
              state === "committed"
                ? current.available
                : current.available + item.quantity,
            reserved: current.reserved - item.quantity,
            updatedAt: now(),
          };
        });
        applied.push(item);
      }
    } catch (error) {
      for (const item of [...applied].reverse()) {
        await updateInventory(item.skuId, (current) => ({
          ...current,
          available:
            state === "committed"
              ? current.available
              : current.available - item.quantity,
          reserved: current.reserved + item.quantity,
          updatedAt: now(),
        }));
      }
      throw error;
    }

    const updated: ProductStockReservationDocument = {
      ...reservation,
      state,
      ...metadata,
      updatedAt: now(),
    };
    await persistence.putReservation(updated);
    return updated;
  };

  const commitStockReservation = (id: string, orderId: string) =>
    transitionReservation(id, "committed", { orderId });

  const releaseStockReservation = (id: string, reason: string) =>
    transitionReservation(id, "released", { reason });

  const reconcileExpiredReservations = async (at: string): Promise<number> => {
    const reservations = await persistence.listPendingExpired(at);
    for (const reservation of reservations) {
      await transitionReservation(reservation._id, "expired", {
        reason: "expired",
      });
    }
    return reservations.length;
  };

  const setInventory = async (
    skuId: string,
    available: number,
    expectedRevision?: string,
  ): Promise<ProductInventoryDocument> => {
    if (!Number.isInteger(available) || available < 0) {
      throw new Error("INVALID_AVAILABLE_STOCK");
    }
    const current = await persistence.getInventory(skuId);
    if (current?._rev !== expectedRevision) {
      throw new Error(`INVENTORY_CONFLICT: ${skuId}`);
    }
    const document: ProductInventoryDocument = {
      _id: `product_inventory:${skuId}`,
      ...(current?._rev ? { _rev: current._rev } : {}),
      type: "product_inventory",
      skuId,
      available,
      reserved: current?.reserved ?? 0,
      updatedAt: now(),
    };
    await persistence.putInventory(document);
    return document;
  };

  return {
    commitStockReservation,
    getInventory: (skuId: string) => persistence.getInventory(skuId),
    reconcileExpiredReservations,
    releaseStockReservation,
    reserveStock,
    setInventory,
  };
};
