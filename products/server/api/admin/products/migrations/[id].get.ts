import { createError, defineEventHandler, getRouterParam } from "h3";
import { createMigrationService } from "#products/server/services/migration-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:migrations:admin");
  const id = getRouterParam(event, "id");
  const data = id ? await createMigrationService().getMigration(id) : null;
  if (!data) {
    throw createError({ statusCode: 404, statusMessage: "Migration not found" });
  }

  return { data, issues: [] };
});
