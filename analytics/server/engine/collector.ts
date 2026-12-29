/**
 * Self-hosted ingestion: resolves the site, applies privacy/bot/IP rules,
 * enriches the hit, and queues it for storage.
 */
import { randomBytes } from "node:crypto";
import { getRequestHeader, type H3Event } from "#database/http";
import type { EngineConfig } from "./config";
import { attachExperimentAssignments } from "./experiment-ingestion";
import { buildRawEvent, parseHitTarget } from "./hit";
import { countGpcPageview } from "./gpc-pageviews";
import { resolveGeo } from "./geo";
import { ipMatchesCidrs, resolveClient } from "./net";
import { getDailySalt, visitorHash } from "./identity";
import { enqueueRawEvent } from "./queue";
import { ensureAppSite } from "./sites";
import { localDay } from "./time";
import { EXPOSURE_EVENT, type SiteDoc } from "./types";
import { isBot, parseUserAgent } from "./ua";

export type CollectOutcome =
  | "stored"
  | "unavailable"
  | "queue_full"
  | "invalid"
  | "disabled"
  | "host"
  | "excluded"
  | "bot"
  | "dnt"
  | "ignored_ip"
  | "rate_limited";

/** In-memory counters since process start, shown in Settings to verify geo detection. */
export const geoStats = { stored: 0, withCountry: 0, fromTimezone: 0, ignoredCloudflareHeaders: 0, since: Date.now() };

/** How many hits ended in each outcome since process start (why hits are dropped). */
export const outcomeStats: Partial<Record<CollectOutcome, number>> = {};

const RATE_WINDOW_MS = 10_000;
const RATE_LIMIT = 30;
const rateBuckets = new Map<string, { start: number; count: number }>();

/** Fixed-window limiter keyed by visitor hash. */
export const isRateLimited = (key: string, now = Date.now()): boolean => {
  const bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start >= RATE_WINDOW_MS) {
    rateBuckets.set(key, { start: now, count: 1 });
    if (rateBuckets.size > 50_000) {
      for (const [k, b] of rateBuckets) if (now - b.start >= RATE_WINDOW_MS) rateBuckets.delete(k);
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT;
};

/**
 * Every hit belongs to the app's single website. A client-supplied
 * `payload.website` is ignored.
 */
export const resolveTargetSite = (config: EngineConfig): Promise<SiteDoc> => ensureAppSite(config);

const runPipeline = async (
  event: H3Event,
  body: unknown,
  config: EngineConfig,
  now = Date.now(),
): Promise<CollectOutcome> => {
  const payload = (body as any)?.payload;
  if (!payload || typeof payload !== "object") return "invalid";
  // Settings never loaded: the database prefix may be wrong, so don't write.
  if (!config.loaded) return "unavailable";

  const userAgent = getRequestHeader(event, "user-agent") || "";
  if (isBot(userAgent)) return "bot";
  if (config.respectDnt && getRequestHeader(event, "dnt") === "1") return "dnt";
  const gpc = config.respectDnt && getRequestHeader(event, "sec-gpc") === "1";
  if (gpc && !config.reportGpcPageviews) return "dnt";
  // Only inspect forwarding headers for excluded traffic when an IP rule needs them.
  const checkedClient = config.ignoreIps.length ? resolveClient(event, config.trustHeaders) : null;
  if (checkedClient && ipMatchesCidrs(checkedClient.ip, config.ignoreIps)) return "ignored_ip";

  const site = await resolveTargetSite(config);
  if (!site.enabled) return "disabled";

  // Stop before deriving a visitor hash, parsing browser details or reading cookies.
  if (gpc) {
    const target = parseHitTarget(body, site);
    if (!target.ok) return target.reason;
    const hasPage = [payload.url, payload.pathname].some(value => typeof value === "string" && value.trim());
    if (target.t === "pv" && hasPage && !target.url.searchParams.has("inline-preview")) {
      await countGpcPageview(config, site, now);
    }
    return "dnt";
  }

  const client = checkedClient ?? resolveClient(event, config.trustHeaders);
  const salt = await getDailySalt(config, localDay(now, site.timezone));
  const visitor = visitorHash(salt, site.id, client.ip, userAgent);
  if (isRateLimited(`${site.id}:${visitor}`, now)) return "rate_limited";

  const geo = resolveGeo(event, (payload as any).timezone, config.geoSource, client.geoHeaders);
  const result = buildRawEvent({
    body,
    site,
    config,
    agent: parseUserAgent(userAgent),
    geo,
    visitor,
    now,
    random: randomBytes(4).toString("hex"),
  });
  if (!result.ok) return result.reason;
  try {
    await attachExperimentAssignments(event, result.doc, (body as { sentAt?: unknown }).sentAt);
  } catch {
    // Ordinary analytics must still work if the site's experiment signing key is unavailable.
  }
  const hit = result.doc;
  if (hit.n === EXPOSURE_EVENT && !hit.experiments?.some(a => a.id === hit.d?.experimentId && a.variant === hit.d?.variant)) {
    return "invalid";
  }
  if (!enqueueRawEvent(config, result.doc)) return "queue_full";
  geoStats.stored += 1;
  if (result.doc.cc) geoStats.withCountry += 1;
  if (geo.via === "timezone") geoStats.fromTimezone += 1;
  if (client.ignoredCloudflareHeaders) geoStats.ignoredCloudflareHeaders += 1;
  return "stored";
};

/** Runs the ingestion pipeline for one request body and counts its outcome. */
export const collectHit = async (
  event: H3Event,
  body: unknown,
  config: EngineConfig,
  now = Date.now(),
): Promise<CollectOutcome> => {
  const outcome = await runPipeline(event, body, config, now);
  outcomeStats[outcome] = (outcomeStats[outcome] ?? 0) + 1;
  return outcome;
};
