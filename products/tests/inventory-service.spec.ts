import { describe, expect, it } from "vitest";
import type {
  ProductInventoryDocument,
  ProductStockReservationDocument,
} from "../app/types/products";
import {
  createInventoryService,
  type InventoryPersistence,
} from "../server/services/inventory-service";

const now = "2026-07-19T20:00:00.000Z";
const later = "2026-07-19T21:00:00.000Z";

const createPersistence = () => {
  const inventory = new Map<string, ProductInventoryDocument>();
  const reservations = new Map<string, ProductStockReservationDocument>();
  let inventoryWrites = 0;
  const persistence: InventoryPersistence = {
    getInventory: async (skuId) => inventory.get(skuId) ?? null,
    putInventory: async (document) => {
      inventoryWrites += 1;
      const saved = {
        ...structuredClone(document),
        _rev: `${inventoryWrites}-inventory`,
      };
      inventory.set(document.skuId, saved);
      return saved;
    },
    getReservation: async (id) => reservations.get(id) ?? null,
    putReservation: async (document) => {
      const existing = reservations.get(document._id);
      if (existing && existing._rev !== document._rev) throw new Error("conflict");
      const saved = {
        ...structuredClone(document),
        _rev: `${Number.parseInt(existing?._rev ?? "0", 10) + 1}-reservation`,
      };
      reservations.set(document._id, saved);
      return saved;
    },
    listPendingExpired: async (at) =>
      Array.from(reservations.values()).filter(
        (reservation) =>
          (reservation.state === "allocating" ||
            reservation.state === "pending") &&
          reservation.expiresAt <= at,
      ),
  };
  inventory.set("sku-a", {
    _id: "product_inventory:sku-a",
    _rev: "1-a",
    type: "product_inventory",
    skuId: "sku-a",
    available: 10,
    reserved: 0,
    updatedAt: now,
  });
  inventory.set("sku-b", {
    _id: "product_inventory:sku-b",
    _rev: "1-b",
    type: "product_inventory",
    skuId: "sku-b",
    available: 1,
    reserved: 0,
    updatedAt: now,
  });
  return { inventory, persistence, reservations };
};

describe("inventory reservation service", () => {
  it("returns fresh revisions for consecutive stock saves", async () => {
    const { persistence } = createPersistence();
    const service = createInventoryService(persistence, () => now);
    const first = await service.setInventory("new-sku", 5, undefined);
    const second = await service.setInventory("new-sku", 7, first._rev);
    expect(first._rev).toBe("1-inventory");
    expect(second._rev).toBe("2-inventory");
  });
  it("returns the same reservation for an idempotency key without double counting", async () => {
    const { inventory, persistence } = createPersistence();
    const service = createInventoryService(persistence, () => now);
    const request = {
      idempotencyKey: "checkout-1",
      items: [{ skuId: "sku-a", quantity: 2 }],
      expiresAt: later,
    };

    const first = await service.reserveStock(request);
    const second = await service.reserveStock({
      ...request,
      expiresAt: "2026-07-19T22:00:00.000Z",
    });

    expect(second._id).toBe(first._id);
    expect(inventory.get("sku-a")).toMatchObject({ available: 8, reserved: 2 });
  });

  it("can restart a released reservation with the same idempotency key", async () => {
    const { inventory, persistence } = createPersistence();
    const service = createInventoryService(persistence, () => now);
    const request = {
      idempotencyKey: "checkout-retry-after-release",
      items: [{ skuId: "sku-a", quantity: 2 }],
      expiresAt: later,
    };

    const first = await service.reserveStock(request);
    await service.releaseStockReservation(first._id, "order-write-failed");
    const retried = await service.reserveStock(request);

    expect(retried).toMatchObject({
      _id: first._id,
      state: "pending",
      reason: undefined,
    });
    expect(inventory.get("sku-a")).toMatchObject({ available: 8, reserved: 2 });
  });

  it("compensates earlier inventory writes when a later SKU is insufficient", async () => {
    const { inventory, persistence, reservations } = createPersistence();
    const service = createInventoryService(persistence, () => now);

    await expect(
      service.reserveStock({
        idempotencyKey: "checkout-2",
        items: [
          { skuId: "sku-b", quantity: 2 },
          { skuId: "sku-a", quantity: 2 },
        ],
        expiresAt: later,
      }),
    ).rejects.toThrow("INSUFFICIENT_STOCK");

    expect(inventory.get("sku-a")).toMatchObject({ available: 10, reserved: 0 });
    expect(Array.from(reservations.values())[0]).toMatchObject({
      state: "released",
      reason: "allocation-failed",
    });
  });

  it("retries revision conflicts at most three times", async () => {
    const { inventory, persistence } = createPersistence();
    let attempts = 0;
    const basePut = persistence.putInventory;
    persistence.putInventory = async (document) => {
      attempts += 1;
      if (attempts < 3) throw new Error("conflict");
      await basePut(document);
    };
    const service = createInventoryService(persistence, () => now);

    await service.reserveStock({
      idempotencyKey: "checkout-3",
      items: [{ skuId: "sku-a", quantity: 1 }],
      expiresAt: later,
    });

    expect(attempts).toBe(3);
    expect(inventory.get("sku-a")?.available).toBe(9);
  });

  it("commits and releases only pending reservations", async () => {
    const { inventory, persistence } = createPersistence();
    const service = createInventoryService(persistence, () => now);
    const committed = await service.reserveStock({
      idempotencyKey: "checkout-4",
      items: [{ skuId: "sku-a", quantity: 2 }],
      expiresAt: later,
    });
    await service.commitStockReservation(committed._id, "order-1");
    expect(inventory.get("sku-a")).toMatchObject({ available: 8, reserved: 0 });

    const released = await service.reserveStock({
      idempotencyKey: "checkout-5",
      items: [{ skuId: "sku-a", quantity: 1 }],
      expiresAt: later,
    });
    await service.releaseStockReservation(released._id, "cancelled");
    expect(inventory.get("sku-a")).toMatchObject({ available: 8, reserved: 0 });
  });

  it("reconciles expired pending reservations", async () => {
    const { inventory, persistence, reservations } = createPersistence();
    const service = createInventoryService(persistence, () => now);
    const reservation = await service.reserveStock({
      idempotencyKey: "checkout-6",
      items: [{ skuId: "sku-a", quantity: 3 }],
      expiresAt: "2026-07-19T19:00:00.000Z",
    });

    expect(await service.reconcileExpiredReservations(now)).toBe(1);
    expect(inventory.get("sku-a")).toMatchObject({ available: 10, reserved: 0 });
    expect(reservations.get(reservation._id)?.state).toBe("expired");
  });

  it("resumes a transition after inventory changed but checkpoint persistence failed", async () => {
    const { inventory, persistence } = createPersistence();
    const service = createInventoryService(persistence, () => now);
    const reservation = await service.reserveStock({
      idempotencyKey: "checkout-resume",
      items: [{ skuId: "sku-a", quantity: 2 }],
      expiresAt: later,
    });
    const basePut = persistence.putReservation;
    let writes = 0;
    persistence.putReservation = async (document) => {
      writes += 1;
      if (writes === 2) throw new Error("checkpoint unavailable");
      return basePut(document);
    };

    await expect(
      service.commitStockReservation(reservation._id, "order-resume"),
    ).rejects.toThrow("checkpoint unavailable");
    expect(inventory.get("sku-a")).toMatchObject({ available: 8, reserved: 0 });

    await service.commitStockReservation(reservation._id, "order-resume");
    expect(inventory.get("sku-a")).toMatchObject({ available: 8, reserved: 0 });
  });

  it("resumes allocation after inventory changed but its checkpoint failed", async () => {
    const { inventory, persistence } = createPersistence();
    const basePut = persistence.putReservation;
    let writes = 0;
    persistence.putReservation = async (document) => {
      writes += 1;
      if (writes === 2) throw new Error("allocation checkpoint unavailable");
      return basePut(document);
    };
    const service = createInventoryService(persistence, () => now);
    const request = {
      idempotencyKey: "checkout-allocation-resume",
      items: [{ skuId: "sku-a", quantity: 2 }],
      expiresAt: later,
    };

    await expect(service.reserveStock(request)).rejects.toThrow(
      "allocation checkpoint unavailable",
    );
    expect(inventory.get("sku-a")).toMatchObject({ available: 8, reserved: 2 });

    const reservation = await service.reserveStock(request);
    expect(reservation.state).toBe("pending");
    expect(inventory.get("sku-a")).toMatchObject({ available: 8, reserved: 2 });
  });

  it("compensates an expired allocation interrupted before its checkpoint", async () => {
    const { inventory, persistence, reservations } = createPersistence();
    const basePut = persistence.putReservation;
    let writes = 0;
    persistence.putReservation = async (document) => {
      writes += 1;
      if (writes === 2) throw new Error("allocation checkpoint unavailable");
      return basePut(document);
    };
    const service = createInventoryService(persistence, () => now);

    await expect(
      service.reserveStock({
        idempotencyKey: "checkout-expired-allocation",
        items: [{ skuId: "sku-a", quantity: 2 }],
        expiresAt: "2026-07-19T19:00:00.000Z",
      }),
    ).rejects.toThrow("allocation checkpoint unavailable");

    expect(await service.reconcileExpiredReservations(now)).toBe(1);
    expect(inventory.get("sku-a")).toMatchObject({ available: 10, reserved: 0 });
    expect(Array.from(reservations.values())[0]).toMatchObject({
      state: "expired",
      reason: "allocation-expired",
    });
  });

  it("does not expire stock already associated with a persisted order", async () => {
    const { inventory, persistence } = createPersistence();
    const service = createInventoryService(persistence, () => now);
    const reservation = await service.reserveStock({
      idempotencyKey: "checkout-associated",
      items: [{ skuId: "sku-a", quantity: 2 }],
      expiresAt: "2026-07-19T19:00:00.000Z",
    });
    await service.associateStockReservation(reservation._id, "order-associated");

    expect(await service.reconcileExpiredReservations(now)).toBe(0);
    expect(inventory.get("sku-a")).toMatchObject({ available: 8, reserved: 2 });
  });
});
