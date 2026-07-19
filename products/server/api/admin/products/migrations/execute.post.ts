import { defineEventHandler, readBody } from "h3";
import { createMigrationService } from "#products/server/services/migration-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

interface ExecuteMigrationBody {
  jobId: string;
}

export default defineEventHandler(async (event) => {
  await assertProductsCapability(event, "products:migrations:admin");
  const body = await readBody<ExecuteMigrationBody>(event);
  const data = await createMigrationService().executeLegacyMigration(body.jobId);

  return { data, issues: [] };
});
