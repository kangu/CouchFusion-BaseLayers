import {
  createError,
  defineEventHandler,
  getHeader,
  setResponseHeader,
  type H3Event,
  useAppConfig,
  useRuntimeConfig,
} from "#database/http";
import { getView } from "#database/utils/couchdb";
import { getContentDatabaseName } from "#content/server/utils/database";
import { normalizePagePath } from "#content/utils/page";
import { normalizePublicationState } from "#content/utils/page-documents";
import {
  resolveIgnoredPrefixes,
  isContentRoute,
} from "#content/utils/content-route";

export type SitemapRoute = string | { path: string; updatedAt?: string | null; lastmod?: string | null };

export interface SitemapOptions {
  /** Opt out of automatic Nuxt page discovery and appConfig sitemapExtraRoutes. */
  includeConfiguredRoutes?: boolean;
  /** Additional public app routes, resolved separately for each request. */
  routes?: (event: H3Event) => readonly SitemapRoute[] | Promise<readonly SitemapRoute[]>;
  /** Further restrict the content documents that the layer would normally list. */
  includeContent?: (page: Pick<ContentRouteCandidate, "path" | "basePath" | "doc">) => boolean;
  /** Override the default configured URL / proxy header origin lookup. */
  origin?: (event: H3Event) => string;
}

type SitemapEntry = {
  path: string;
  updatedAt: string | null;
};

type ContentRouteCandidate = {
  path: string;
  basePath: string;
  doc: Record<string, any> | undefined;
  row: any;
};

type ContentRouteResult = {
  entries: SitemapEntry[];
  nonPublicPaths: Set<string>;
};

const escapeXml = (value: string): string => {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
};

const toIsoDate = (value: string | null): string | null => {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toISOString();
};

const loadStaticRoutes = (runtimeConfig: any): string[] => {
  const configured = Array.isArray(
    runtimeConfig?.content?.sitemap?.staticRoutes,
  )
    ? runtimeConfig.content.sitemap.staticRoutes
    : [];

  return configured;
};

const readDocumentMeta = (
  rawDoc: Record<string, any> | undefined,
): Record<string, any> => {
  if (rawDoc?.meta && typeof rawDoc.meta === "object") {
    return rawDoc.meta;
  }
  if (rawDoc?.metadata && typeof rawDoc.metadata === "object") {
    return rawDoc.metadata;
  }
  return {};
};

const resolveContentBasePath = (
  rawDoc: Record<string, any> | undefined,
  fallbackPath: string,
): string => {
  const meta = readDocumentMeta(rawDoc);
  const i18n = meta?.contentI18n;
  const candidate =
    i18n && typeof i18n === "object" && typeof i18n.basePath === "string"
      ? i18n.basePath
      : typeof rawDoc?.contentBasePath === "string"
        ? rawDoc.contentBasePath
        : fallbackPath;

  return normalizePagePath(candidate);
};

const loadContentRoutes = async (
  ignoredPrefixes: string[],
  includeContent: SitemapOptions["includeContent"],
): Promise<ContentRouteResult> => {
  const databaseName = getContentDatabaseName();
  const viewResult = await getView(databaseName, "content", "by_path", {
    include_docs: true,
  });

  const rows = Array.isArray(viewResult?.rows) ? viewResult.rows : [];
  const candidates = rows.reduce<ContentRouteCandidate[]>((acc, row: any) => {
    const rawDoc: Record<string, any> | undefined = row?.doc;
    const rawPath =
      typeof row?.key === "string"
        ? row.key
        : rawDoc?._id
          ? rawDoc._id.replace(/^page-/, "")
          : null;

    if (!rawPath) {
      return acc;
    }

    const normalizedPath = normalizePagePath(rawPath);
    acc.push({
      path: normalizedPath,
      basePath: resolveContentBasePath(rawDoc, normalizedPath),
      doc: rawDoc,
      row,
    });

    return acc;
  }, []);

  const nonPublicBasePaths = new Set(
    candidates
      .filter((entry) => normalizePublicationState(entry.doc?.publicationState) !== "published")
      .map((entry) => entry.basePath),
  );
  const nonPublicPaths = new Set<string>();

  const entries = candidates.reduce<SitemapEntry[]>((acc, candidate) => {
    const rawDoc = candidate.doc;
    const normalizedPath = candidate.path;

    if (nonPublicBasePaths.has(candidate.basePath)) {
      nonPublicPaths.add(candidate.basePath);
      nonPublicPaths.add(candidate.path);
      return acc;
    }

    if (!isContentRoute(normalizedPath, ignoredPrefixes)) {
      return acc;
    }

    const navigationEnabled =
      typeof rawDoc?.navigation === "boolean" ? rawDoc.navigation : true;
    if (!navigationEnabled) {
      return acc;
    }

    const meta = readDocumentMeta(rawDoc);

    if (meta?.sitemap?.exclude === true || (includeContent && !includeContent(candidate))) {
      return acc;
    }

    const updatedAt =
      rawDoc?.updatedAt ?? rawDoc?.updated_at ?? candidate.row?.value?.updatedAt ?? null;

    acc.push({
      path: normalizedPath,
      updatedAt: typeof updatedAt === "string" ? updatedAt : null,
    });

    return acc;
  }, []);

  return { entries, nonPublicPaths };
};

const parseExtraRoutes = (value: any): SitemapEntry[] => {
  if (!value) {
    return [];
  }

  const entries: SitemapEntry[] = [];

  const pushRoute = (pathValue: any, lastmodValue: any) => {
    if (typeof pathValue !== "string") {
      return;
    }

    entries.push({
      path: normalizePagePath(pathValue),
      updatedAt: typeof lastmodValue === "string" ? lastmodValue : null,
    });
  };

  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string") {
        pushRoute(item, null);
        continue;
      }

      if (item && typeof item === "object") {
        pushRoute(
          item.path ?? item.route,
          item.lastmod ?? item.updatedAt ?? null,
        );
      }
    }
  } else if (typeof value === "object" && typeof value.path === "string") {
    pushRoute(value.path, value.lastmod ?? value.updatedAt ?? null);
  }

  return entries;
};

// Request-time providers supply local paths. Reject ambiguous inputs before
// normalization so a missing slug or a dot segment cannot turn into another URL.
// The existing sitemapExtraRoutes parser retains its original behavior.
const isLocalRoute = (route: SitemapRoute): boolean => {
  const path = typeof route === "string" ? route : route?.path;
  if (typeof path !== "string" || !path.startsWith("/") || path.includes("//")) return false;
  try {
    return path.split("/").every((part) => {
      const decoded = decodeURIComponent(part);
      return decoded !== "." && decoded !== ".." && !/[\\/?#%\u0000-\u0020\u007f]/.test(decoded);
    });
  } catch {
    return false;
  }
};

const resolveSiteOrigin = (event: any, runtimeConfig: any): string => {
  const configured =
    runtimeConfig?.public?.siteUrl ||
    runtimeConfig?.public?.siteURL ||
    runtimeConfig?.siteUrl;

  if (typeof configured === "string" && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, "");
  }

  const forwardedProto = getHeader(event, "x-forwarded-proto") || "https";
  const forwardedHost = getHeader(event, "x-forwarded-host");
  const host = forwardedHost || getHeader(event, "host") || "localhost";

  return `${forwardedProto}://${host}`.replace(/\/+$/, "");
};

const buildSitemapXml = (origin: string, entries: SitemapEntry[]): string => {
  const items = entries
    .map((entry) => {
      const trimmedOrigin = origin.replace(/\/+$/, "");
      const loc =
        entry.path === "/"
          ? `${trimmedOrigin}/`
          : `${trimmedOrigin}${entry.path}`;
      const lastmod = toIsoDate(entry.updatedAt);

      const segments = [`  <url>`, `    <loc>${escapeXml(loc)}</loc>`];

      if (lastmod) {
        segments.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`);
      }

      segments.push(`  </url>`);

      return segments.join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    items,
    "</urlset>",
  ].join("\n");
};

export const createSitemapHandler = (options: SitemapOptions = {}) => defineEventHandler(async (event) => {
  try {
    const runtimeConfig = useRuntimeConfig();
    const contentConfig: Record<string, unknown> | undefined = useAppConfig()?.content;
    const ignoredPrefixes = resolveIgnoredPrefixes(contentConfig);

    const entriesMap = new Map<string, SitemapEntry>();

    const configured = options.includeConfiguredRoutes !== false;
    const staticRoutes = configured ? loadStaticRoutes(runtimeConfig) : [];
    for (const route of staticRoutes) {
      if (typeof route !== "string") {
        continue;
      }

      const normalizedPath = normalizePagePath(route);
      if (!isContentRoute(normalizedPath, ignoredPrefixes)) {
        continue;
      }

      entriesMap.set(normalizedPath, {
        path: normalizedPath,
        updatedAt: null,
      });
    }

    const extraRoutes = parseExtraRoutes(
      configured ? contentConfig?.sitemapExtraRoutes : undefined,
    );
    for (const entry of extraRoutes) {
      if (!isContentRoute(entry.path, ignoredPrefixes)) {
        continue;
      }

      const existing = entriesMap.get(entry.path);
      if (existing && existing.updatedAt) {
        continue;
      }

      entriesMap.set(entry.path, {
        path: entry.path,
        updatedAt: entry.updatedAt ?? existing?.updatedAt ?? null,
      });
    }

    const [contentRoutes, providedRoutes] = await Promise.all([
      loadContentRoutes(ignoredPrefixes, options.includeContent),
      options.routes?.(event),
    ]);
    // An app can explicitly provide its own Nuxt routes. Only the automatic
    // content exclusions are bypassed. Manual and reserved prefixes still win.
    const appRoutes: SitemapEntry[] = [];
    if (providedRoutes?.length) {
      const appIgnored = resolveIgnoredPrefixes(contentConfig, {
        includeAuto: false, includeMerged: false,
      });
      for (const entry of parseExtraRoutes(providedRoutes.filter(isLocalRoute))) {
        const decoded = decodeURIComponent(entry.path);
        if (isContentRoute(entry.path, appIgnored) && isContentRoute(decoded, appIgnored)) {
          appRoutes.push(entry);
        }
      }
    }

    for (const entry of [...appRoutes, ...contentRoutes.entries]) {
      const existing = entriesMap.get(entry.path);
      if (!existing) {
        entriesMap.set(entry.path, entry);
        continue;
      }

      const existingDate = existing.updatedAt
        ? new Date(existing.updatedAt)
        : null;
      const incomingDate = entry.updatedAt ? new Date(entry.updatedAt) : null;

      if (!existingDate || (incomingDate && incomingDate > existingDate)) {
        entriesMap.set(entry.path, entry);
      }
    }

    // A non-public page may also have been supplied by a static or dynamic source.
    for (const path of contentRoutes.nonPublicPaths) {
      entriesMap.delete(path);
    }

    const origin = options.origin?.(event) ?? resolveSiteOrigin(event, runtimeConfig);
    const finalEntries = Array.from(entriesMap.values()).sort((a, b) =>
      a.path.localeCompare(b.path),
    );

    setResponseHeader(event, "Content-Type", "application/xml; charset=utf-8");
    setResponseHeader(
      event,
      "Cache-Control",
      "no-store, no-cache, must-revalidate, proxy-revalidate",
    );
    setResponseHeader(event, "Pragma", "no-cache");
    setResponseHeader(event, "Expires", "0");

    return buildSitemapXml(origin, finalEntries);
  } catch (error) {
    console.error("Content layer sitemap generation failed:", error);
    throw createError({
      statusCode: 500,
      statusMessage: "Failed to generate sitemap",
    });
  }
});
