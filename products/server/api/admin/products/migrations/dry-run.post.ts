import { defineEventHandler, readBody } from "h3";
import { createMigrationService } from "#products/server/services/migration-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

interface DryRunMigrationBody {
  appSlug: string;
  sourceDatabase: string;
}

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:migrations:admin");
  const body = await readBody<DryRunMigrationBody>(event);
  const data = await createMigrationService().dryRunLegacyMigration(body);

  return { data, issues: [] };
});
