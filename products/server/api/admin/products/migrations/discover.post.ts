import { defineEventHandler, readBody } from "h3";
import { createMigrationService } from "#products/server/services/migration-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

interface DiscoverMigrationBody {
  appSlug: string;
  sourceDatabase: string;
}

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:migrations:admin");
  const body = await readBody<DiscoverMigrationBody>(event);
  const data = await createMigrationService().discoverLegacyProducts(
    body.appSlug,
    body.sourceDatabase,
  );

  return { data, issues: [] };
});
