/**
 * Admin / viewer API: `/api/analytics/admin/**`.
 */
import { useRuntimeConfig, fetchInternal, createError, setResponseHeaders } from "#database/http";
import { readConfigSection, resetEngineConfigCache, resolveEngineConfig, type EngineConfig } from "./config";
import { canReadSite, requireUser, notFound, type AnalyticsUser } from "./access";
import { rebuildRange, resetSiteData } from "./aggregator";
import { toCsv } from "./csv";
import { getExperimentComparison, getMetrics, getOverview, getPages, getRealtime, parseFilters, resolveRange } from "./query";
import { gpcPageviews } from "./gpc-pageviews";
import { geoStats, outcomeStats } from "./collector";
import { pendingRawEvents, queueStats, rawWritesFailing } from "./queue";
import { ensureAppSite, sanitizeSite, saveSite, setShareToken } from "./sites";
import { mainDb } from "./storage";
import type { Route, RouteContext } from "./router";
import type { ExperimentSelection } from "./experiment-report";
import type { SiteDoc, SiteGoal } from "./types";
import { isValidTimeZone, localDay, normalizeDayInput } from "./time";
import { writeCouchConfigValue } from "#database/utils/couch-config";
import { GEO_SOURCES } from "./geo";
import { HEADER_TRUST_MODES, parseCidrList } from "./net";

export interface AdminContext {
  config: EngineConfig;
  user: AnalyticsUser;
  site: SiteDoc | null;
}

export type AdminRoute = Route<AdminContext> & { admin?: boolean };

const requireSite = (ctx: AdminContext): SiteDoc => {
  if (!ctx.site) throw notFound();
  return ctx.site;
};

const adminOnly = (ctx: AdminContext) => {
  if (!ctx.user.isAdmin) throw notFound();
};

const publicSite = (site: SiteDoc, user: AnalyticsUser) => {
  const { _rev, ...rest } = site;
  return user.isAdmin ? rest : { ...rest, shareToken: null, allowedRoles: [] };
};

function selectedExperiment(query: Record<string, unknown>): ExperimentSelection | undefined {
  if (!query.experiment) return;
  if (typeof query.experiment !== "string" || !/^[0-9a-f-]{36}$/i.test(query.experiment)) {
    throw createError({ statusCode: 400, statusMessage: "Invalid experiment" });
  }
  if (query.arm && query.arm !== "A" && query.arm !== "B") {
    throw createError({ statusCode: 400, statusMessage: "Invalid experiment arm" });
  }
  return { id: query.experiment, arm: query.arm as "A" | "B" | undefined };
}

async function adminOverview(ctx: AdminContext & RouteContext) {
  const site = requireSite(ctx);
  const experiment = selectedExperiment(ctx.query);
  if (experiment) {
    // Forward the authenticated request to the optional Content layer only for scenario queries.
    const registry = await fetchInternal<{ experiments: { id: string; siteId?: string; goal?: SiteGoal; goalId?: string }[] }>(
      ctx.event, "/api/content/experiment-registry",
    );
    const scenario = registry.experiments?.find(item => item.id === experiment.id && (!item.siteId || item.siteId === site.id));
    if (!scenario) throw notFound();
    experiment.goal = scenario.goal ?? site.goals.find(goal => goal.id === scenario.goalId);
  }
  const result = await getOverview(ctx.config, site, ctx.query, experiment);
  // Daily totals have no visitor, path, experiment or time-of-day breakdown.
  if (!ctx.config.reportGpcPageviews || !ctx.config.respectDnt || experiment ||
      result.range.preset === "24h" || parseFilters(ctx.query.filters).length) return result;
  const from = normalizeDayInput(result.range.from)!;
  const to = normalizeDayInput(result.range.to)!;
  return { ...result, gpcPageviews: await gpcPageviews(ctx.config, site, from, to).catch(() => null) };
}

async function adminRealtime(ctx: AdminContext) {
  const site = requireSite(ctx);
  const result = await getRealtime(ctx.config, site);
  if (!ctx.config.reportGpcPageviews || !ctx.config.respectDnt) return result;
  const today = localDay(result.now, site.timezone);
  return { ...result, gpcPageviewsToday: await gpcPageviews(ctx.config, site, today, today).catch(() => null) };
}

/** Resolve every requested run against the same authenticated registry as the overview. */
async function adminExperimentComparison(ctx: AdminContext & RouteContext) {
  const site = requireSite(ctx);
  const ids = typeof ctx.query.runs === "string" ? ctx.query.runs.split(",") : [];
  if (ids.length < 2 || ids.length > 3 || new Set(ids).size !== ids.length || ids.some(id => !/^[0-9a-f-]{36}$/i.test(id))) {
    throw createError({ statusCode: 400, statusMessage: "Choose two or three different scenarios." });
  }
  const goal = site.goals.find(item => item.id === ctx.query.goal);
  if (ctx.query.goal && !goal) throw createError({ statusCode: 400, statusMessage: "Choose an available conversion goal." });
  const { experiments } = await fetchInternal<{ experiments: { id: string; siteId?: string }[] }>(ctx.event, "/api/content/experiment-registry");
  if (!ids.every(id => experiments.some(item => item.id === id && (!item.siteId || item.siteId === site.id)))) throw notFound();
  return getExperimentComparison(ctx.config, site, ctx.query, ids, goal);
}

/** `_config` keys editable from the admin UI (flat strings). */
export const EDITABLE_SETTINGS = [
  "analytics_ignore_ips",
  "analytics_respect_dnt",
  "analytics_raw_retention_months",
  "analytics_max_scan_days",
  "analytics_persistent_id",
  "analytics_geo_source",
  "analytics_trust_headers",
  "analytics_aggregator_enabled",
] as const;

const validateSetting = (key: string, value: string) => {
  const fail = (message: string) => {
    throw createError({ statusCode: 400, statusMessage: `${key}: ${message}` });
  };
  if (value === "") return;
  if (key === "analytics_geo_source" && !(GEO_SOURCES as string[]).includes(value)) fail(GEO_SOURCES.join(" | "));
  if (key === "analytics_trust_headers" && !(HEADER_TRUST_MODES as string[]).includes(value)) fail(HEADER_TRUST_MODES.join(" | "));
  if (["analytics_respect_dnt", "analytics_persistent_id", "analytics_aggregator_enabled"].includes(key) && !["true", "false"].includes(value)) fail("true | false");
  if (["analytics_raw_retention_months", "analytics_max_scan_days"].includes(key) && !/^\d{1,4}$/.test(value)) fail("number expected");
  if (key === "analytics_ignore_ips") {
    const entries = value.split(",").map((v) => v.trim()).filter(Boolean);
    if (parseCidrList(value).length !== entries.length) fail("invalid IP/CIDR entry");
  }
};

export const coreAdminRoutes: AdminRoute[] = [
  { method: "GET", path: "site/experiment-comparison", handler: adminExperimentComparison },
  {
    method: "GET",
    path: "status",
    admin: true,
    handler: ({ config, user }) => ({
      slug: config.slug,
      section: config.section,
      configLoaded: config.loaded,
      siteId: config.defaultSiteId,
      aggregatorEnabled: config.aggregatorEnabled,
      persistentId: config.persistentId,
      maxScanDays: config.maxScanDays,
      rawRetentionMonths: config.rawRetentionMonths,
      database: user.isAdmin ? mainDb(config) : undefined,
      pendingEvents: pendingRawEvents(),
      writes: { ...queueStats, failing: rawWritesFailing() },
      geo: { source: config.geoSource, trustHeaders: config.trustHeaders, ...geoStats },
      outcomes: { ...outcomeStats },
      user: { name: user.name, isAdmin: user.isAdmin },
    }),
  },
  {
    method: "POST",
    path: "status/refresh",
    admin: true,
    handler: async () => {
      resetEngineConfigCache();
      return { ok: true };
    },
  },
  {
    method: "GET",
    path: "settings",
    admin: true,
    handler: async ({ config }) => {
      // Strict read: on failure the page shows an error instead of blank values
      // that a save would then write back over the real ones.
      const all = await readConfigSection(config.section).catch(() => {
        throw createError({ statusCode: 502, statusMessage: `Could not read _config ${config.section}` });
      });
      return {
        section: config.section,
        values: Object.fromEntries(EDITABLE_SETTINGS.map((key) => [key, all[key] ?? null])),
      };
    },
  },
  {
    method: "PUT",
    path: "settings",
    admin: true,
    handler: async ({ config, body }) => {
      const updates = body?.values ?? {};
      const written: string[] = [];
      for (const key of EDITABLE_SETTINGS) {
        if (!(key in updates)) continue;
        const value = String(updates[key] ?? "").trim();
        validateSetting(key, value);
        if (!(await writeCouchConfigValue(config.section, key, value))) {
          throw createError({ statusCode: 502, statusMessage: `Could not write ${config.section}.${key}` });
        }
        written.push(key);
      }
      resetEngineConfigCache();
      return { ok: true, written };
    },
  },
  {
    method: "GET",
    path: "site",
    handler: (ctx) => ({ site: publicSite(requireSite(ctx), ctx.user) }),
  },
  {
    method: "PUT",
    path: "site",
    admin: true,
    handler: async (ctx) => {
      const existing = requireSite(ctx);
      if (ctx.body?.timezone && !isValidTimeZone(ctx.body.timezone)) {
        throw createError({ statusCode: 400, statusMessage: "Invalid timezone" });
      }
      return { site: await saveSite(ctx.config, sanitizeSite(ctx.body ?? {}, existing)) };
    },
  },
  {
    method: "POST",
    path: "site/share",
    admin: true,
    handler: async (ctx) => ({
      site: await setShareToken(ctx.config, requireSite(ctx), ctx.body?.enabled !== false),
    }),
  },
  {
    method: "GET",
    path: "site/overview",
    handler: adminOverview,
  },
  {
    method: "GET",
    path: "site/metrics/:dim",
    handler: (ctx) => getMetrics(ctx.config, requireSite(ctx), ctx.params.dim!, ctx.query, selectedExperiment(ctx.query)),
  },
  {
    method: "GET",
    path: "site/pages",
    handler: ctx => getPages(ctx.config, requireSite(ctx), ctx.query, selectedExperiment(ctx.query)),
  },
  {
    method: "GET",
    path: "site/realtime",
    handler: adminRealtime,
  },
  {
    method: "POST",
    path: "site/rebuild",
    admin: true,
    handler: async (ctx) => {
      const site = requireSite(ctx);
      const from = normalizeDayInput(ctx.body?.from);
      const to = normalizeDayInput(ctx.body?.to) ?? from;
      if (!from || !to) throw createError({ statusCode: 400, statusMessage: "from/to required (YYYY-MM-DD)" });
      return rebuildRange(ctx.config, site, from <= to ? from : to, from <= to ? to : from);
    },
  },
  {
    method: "POST",
    path: "site/reset",
    admin: true,
    handler: async (ctx) => {
      if (ctx.body?.confirm !== requireSite(ctx).id) {
        throw createError({ statusCode: 400, statusMessage: "Type the site id to confirm" });
      }
      return resetSiteData(ctx.config, requireSite(ctx));
    },
  },
  {
    method: "GET",
    path: "site/export",
    handler: async (ctx) => {
      const site = requireSite(ctx);
      const dim = String(ctx.query.dim ?? "page");
      const result = await getMetrics(ctx.config, site, dim, { ...ctx.query, limit: 500, offset: 0 }, selectedExperiment(ctx.query));
      const range = resolveRange(ctx.query, site.timezone);
      setResponseHeaders(ctx.event, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${site.id}-${dim}-${range.from}-${range.to}.csv"`,
      });
      return toCsv(
        [dim, "visitors", "visits", "pageviews", "events", "bounce_rate", "avg_duration_s"],
        result.rows.map((row) => [row.value.replace(/\u001f/g, " / "), row.v ?? 0, row.vi ?? 0, row.pv ?? 0, row.c ?? 0, row.bounceRate ?? "", row.avgDuration ?? ""]),
      );
    },
  },
];


/** Builds the admin context: config, user, site (with read access check). */
export const buildAdminContext = async (base: RouteContext, route?: Route<AdminContext>): Promise<AdminContext> => {
  const user = await requireUser(base.event);
  const config = await resolveEngineConfig(useRuntimeConfig());
  // One website per app: every `site/**` route works on it.
  let site: SiteDoc | null = null;
  if (/^site(\/|$)/.test(route?.path ?? "")) {
    site = await ensureAppSite(config, { fresh: true });
    if (!canReadSite(user, site)) throw notFound();
  }
  const ctx: AdminContext = { config, user, site };
  if ((route as AdminRoute | undefined)?.admin) adminOnly(ctx);
  return ctx;
};
