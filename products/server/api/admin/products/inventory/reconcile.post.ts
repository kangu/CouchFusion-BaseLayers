import { defineEventHandler, readBody } from "h3";
import { createInventoryService } from "#products/server/services/inventory-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

interface ReconcileInventoryBody {
  at?: string;
}

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:inventory:edit");
  const body = await readBody<ReconcileInventoryBody>(event);
  const reconciled = await createInventoryService().reconcileExpiredReservations(
    body.at ?? new Date().toISOString(),
  );

  return { data: { reconciled }, issues: [] };
});
