// CORS preflight for cross-origin trackers (standalone /a.js on other domains).
import { useRuntimeConfig, defineEventHandler, setResponseStatus } from "#database/http";
import { resolveEngineConfig } from "../engine/config";
import { applyCollectCors } from "../engine/cors";

export default defineEventHandler(async (event) => {
  const engine = await resolveEngineConfig(useRuntimeConfig());
  await applyCollectCors(event, engine);
  setResponseStatus(event, 204);
  return "";
});
