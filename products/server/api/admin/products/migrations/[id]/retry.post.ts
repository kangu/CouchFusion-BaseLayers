import { createError, defineEventHandler, getRouterParam } from "h3";
import { createMigrationService } from "#products/server/services/migration-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:migrations:admin");
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: "Migration ID required" });
  }
  const data = await createMigrationService().executeLegacyMigration(id);

  return { data, issues: [] };
});
