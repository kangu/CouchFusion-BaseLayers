import { createError, defineEventHandler, getRouterParam, readBody } from "h3";
import { publishProductSchema } from "#products/server/services/schema-service";
import { assertProductsCapability } from "#products/server/utils/capabilities";

interface PublishSchemaBody {
  revision: string;
}

export default defineEventHandler(async (event) => {
  const session = await assertProductsCapability(
    event,
    "products:schema:publish",
  );
  const id = getRouterParam(event, "id");
  const body = await readBody<PublishSchemaBody>(event);
  if (!id || !body.revision) {
    throw createError({
      statusCode: 400,
      statusMessage: "Product type ID and revision required",
    });
  }

  const data = await publishProductSchema(
    id,
    body.revision,
    session.userCtx.name ?? "unknown",
  );

  return { data, issues: [] };
});
