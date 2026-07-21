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
  putInventory(document: ProductInventoryDocument): Promise<ProductInventoryDocument>;
  getReservation(id: string): Promise<ProductStockReservationDocument | null>;
  putReservation(
    document: ProductStockReservationDocument,
  ): Promise<ProductStockReservationDocument>;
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
    const result = await putDocument(getProductsDatabaseName(), document);
    return { ...document, ...(result.rev ? { _rev: result.rev } : {}) };
  },
  getReservation: async (id) =>
    getDocument<ProductStockReservationDocument>(getProductsDatabaseName(), id),
  putReservation: async (document) => {
    const result = await putDocument(getProductsDatabaseName(), document);
    return { ...document, ...(result.rev ? { _rev: result.rev } : {}) };
  },
  listPendingExpired: async (at) => {
    const responses = await Promise.all(
      ["allocating", "pending"].map((state) =>
        getView(
          getProductsDatabaseName(),
          "products",
          "reservations_by_state_and_expiry",
          {
            startkey: [state],
            endkey: [state, at, {}],
            include_docs: true,
          },
        ),
      ),
    );
    return responses.flatMap((response) => response?.rows ?? [])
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
      if (updated === current) return current;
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
    reservationDocumentId: string,
    items: ProductStockReservationItem[],
  ): Promise<void> => {
    for (const item of [...items].reverse()) {
      await updateInventory(item.skuId, (current) => {
        const allocation = current.reservationQuantities?.[reservationDocumentId];
        if (!allocation) return current;
        const reservationQuantities = { ...current.reservationQuantities };
        delete reservationQuantities[reservationDocumentId];
        return {
          ...current,
          available: current.available + allocation,
          reserved: Math.max(0, current.reserved - allocation),
          reservationQuantities,
          updatedAt: now(),
        };
      });
    }
  };

  const reserveStock = async (
    request: ReserveStockRequest,
  ): Promise<ProductStockReservationDocument> => {
    const idempotencyKey = request.idempotencyKey.trim();
    if (!idempotencyKey) throw new Error("IDEMPOTENCY_KEY_REQUIRED");
    const items = normalizeItems(request.items);
    const id = reservationId(idempotencyKey);
    let existing = await persistence.getReservation(id);
    if (existing) {
      if (!sameRequest(existing, { ...request, idempotencyKey }, items)) {
        throw new Error(`IDEMPOTENCY_KEY_CONFLICT: ${idempotencyKey}`);
      }
      if (existing.state === "released" || existing.state === "expired") {
        if (existing.orderId) {
          throw new Error(`RESERVATION_ALREADY_ASSOCIATED: ${id}`);
        }
        existing = await persistence.putReservation({
          ...existing,
          state: "allocating",
          allocationProcessedSkuIds: [],
          expiresAt: request.expiresAt,
          reason: undefined,
          transition: undefined,
          updatedAt: now(),
        });
      } else if (existing.state !== "allocating") {
        return existing;
      }
    } else {
      const timestamp = now();
      existing = await persistence.putReservation({
        _id: id,
        type: "product_stock_reservation",
        idempotencyKey,
        state: "allocating",
        items,
        allocationProcessedSkuIds: [],
        expiresAt: request.expiresAt,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }

    try {
      for (const item of items) {
        if (existing.allocationProcessedSkuIds?.includes(item.skuId)) continue;
        await updateInventory(item.skuId, (current) => {
          const existingAllocation = current.reservationQuantities?.[id];
          if (existingAllocation === item.quantity) return current;
          if (existingAllocation !== undefined) {
            throw new Error(`RESERVATION_ALLOCATION_CONFLICT: ${item.skuId}`);
          }
          if (current.available < item.quantity) {
            throw new Error(`INSUFFICIENT_STOCK: ${item.skuId}`);
          }
          return {
            ...current,
            available: current.available - item.quantity,
            reserved: current.reserved + item.quantity,
            reservationQuantities: {
              ...(current.reservationQuantities ?? {}),
              [id]: item.quantity,
            },
            updatedAt: now(),
          };
        });
        existing = await persistence.putReservation({
          ...existing,
          allocationProcessedSkuIds: [
            ...(existing.allocationProcessedSkuIds ?? []),
            item.skuId,
          ],
          updatedAt: now(),
        });
      }

      return await persistence.putReservation({
        ...existing,
        state: "pending",
        allocationProcessedSkuIds: undefined,
        updatedAt: now(),
      });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes("INSUFFICIENT_STOCK")
      ) {
        await compensateReservation(id, items);
        await persistence.putReservation({
          ...existing,
          state: "released",
          allocationProcessedSkuIds: undefined,
          reason: "allocation-failed",
          updatedAt: now(),
        });
      }
      throw error;
    }
  };

  const transitionReservation = async (
    id: string,
    state: Exclude<ProductStockReservationState, "allocating" | "pending">,
    metadata: { orderId?: string; reason?: string } = {},
  ): Promise<ProductStockReservationDocument> => {
    let reservation = await persistence.getReservation(id);
    if (!reservation) throw new Error(`RESERVATION_NOT_FOUND: ${id}`);
    if (reservation.state === "allocating") {
      throw new Error(`RESERVATION_ALLOCATION_INCOMPLETE: ${id}`);
    }
    if (reservation.state !== "pending") {
      if (
        reservation.state === state &&
        (!metadata.orderId || reservation.orderId === metadata.orderId)
      ) {
        return reservation;
      }
      throw new Error(`RESERVATION_STATE_CONFLICT: ${id}`);
    }

    if (reservation.transition) {
      if (
        reservation.transition.targetState !== state ||
        (metadata.orderId && reservation.transition.orderId !== metadata.orderId)
      ) {
        throw new Error(`RESERVATION_TRANSITION_CONFLICT: ${id}`);
      }
    } else {
      reservation = await persistence.putReservation({
        ...reservation,
        transition: {
          targetState: state,
          processedSkuIds: [],
          ...metadata,
        },
        updatedAt: now(),
      });
    }

    for (const item of reservation.items) {
      if (reservation.transition!.processedSkuIds.includes(item.skuId)) continue;
      await updateInventory(item.skuId, (current) => {
        const hasLedger = current.reservationQuantities !== undefined;
        const allocation = current.reservationQuantities?.[id]
          ?? (hasLedger ? 0 : item.quantity);
        if (!allocation) return current;
        if (allocation !== item.quantity || current.reserved < allocation) {
          throw new Error(`RESERVED_STOCK_MISMATCH: ${item.skuId}`);
        }
        const reservationQuantities = { ...(current.reservationQuantities ?? {}) };
        delete reservationQuantities[id];
        return {
          ...current,
          available: state === "committed"
            ? current.available
            : current.available + allocation,
          reserved: current.reserved - allocation,
          reservationQuantities,
          updatedAt: now(),
        };
      });
      reservation = await persistence.putReservation({
        ...reservation,
        transition: {
          ...reservation.transition!,
          processedSkuIds: [
            ...reservation.transition!.processedSkuIds,
            item.skuId,
          ],
        },
        updatedAt: now(),
      });
    }

    return persistence.putReservation({
      ...reservation,
      state,
      ...metadata,
      transition: undefined,
      updatedAt: now(),
    });
  };

  const commitStockReservation = (id: string, orderId: string) =>
    transitionReservation(id, "committed", { orderId });

  const releaseStockReservation = (id: string, reason: string) =>
    transitionReservation(id, "released", { reason });

  const associateStockReservation = async (
    id: string,
    orderId: string,
  ): Promise<ProductStockReservationDocument> => {
    const reservation = await persistence.getReservation(id);
    if (!reservation) throw new Error(`RESERVATION_NOT_FOUND: ${id}`);
    if (reservation.orderId && reservation.orderId !== orderId) {
      throw new Error(`RESERVATION_ORDER_CONFLICT: ${id}`);
    }
    if (reservation.orderId === orderId) return reservation;
    if (reservation.state !== "pending") {
      throw new Error(`RESERVATION_STATE_CONFLICT: ${id}`);
    }
    return persistence.putReservation({
      ...reservation,
      orderId,
      updatedAt: now(),
    });
  };

  const reconcileExpiredReservations = async (at: string): Promise<number> => {
    const reservations = await persistence.listPendingExpired(at);
    let reconciled = 0;
    for (const reservation of reservations) {
      if (reservation.state === "allocating") {
        await compensateReservation(reservation._id, reservation.items);
        await persistence.putReservation({
          ...reservation,
          state: "expired",
          allocationProcessedSkuIds: undefined,
          reason: "allocation-expired",
          updatedAt: now(),
        });
        reconciled += 1;
        continue;
      }
      if (reservation.orderId) continue;
      await transitionReservation(reservation._id, "expired", {
        reason: "expired",
      });
      reconciled += 1;
    }
    return reconciled;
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
      ...(current?.reservationQuantities
        ? { reservationQuantities: { ...current.reservationQuantities } }
        : {}),
      updatedAt: now(),
    };
    return await persistence.putInventory(document);
  };

  return {
    associateStockReservation,
    commitStockReservation,
    getInventory: (skuId: string) => persistence.getInventory(skuId),
    reconcileExpiredReservations,
    releaseStockReservation,
    reserveStock,
    setInventory,
  };
};
