# Self-hosted analytics engine

The analytics layer stores and analyses traffic in CouchDB itself, with feature parity targets of Fathom Lite and Umami. Spec and parity matrix: `docs/specs/2026-10-09T19-47-30Z-self-hosted-analytics-spec.md`.

Collection is always on in every app that extends the layer. There is no mode switch and no third-party forwarding; no `_config` key is required.

## Enabling it in an app

1. `extends`: the app needs `../../layers/database` and `../../layers/analytics`. That alone starts collection. For the dashboard also add `../../layers/auth` and `../../layers/admin_workspace` (admin layout).
2. Install the dashboard dependencies in the app: `bun add apexcharts @iconify/vue`.
3. `runtimeConfig.public.analytics.admin.enabled = true`. This registers `/admin/analytics/**` and adds the "Analytics" sidebar section. Apps that don't set this get no pages (collection still runs).
4. Open `/admin/analytics/settings` and review the website: name, timezone, domains, excluded paths.

**One website per app.** Each app tracks only itself. The website record (`site:<id>`, id = `analytics_default_site_id` or the app slug) is created automatically on first start. There is no website list, no "add website", and the tracker sends no website id; a client-supplied `payload.website` is ignored. The admin and share APIs address it as `site/...`, and the v1 API has no site segment (`/v1/stats`, `/v1/metrics/:dim`, …).

The Nuxt client tracker (`useAnalytics()`, `v-analytics`, router pageviews) needs no changes.

## `_config` keys (flat, `cf_env_[slug]`, all optional)

| Key | Default | Meaning |
|---|---|---|
| `analytics_default_site_id` | app slug | id of the app's single website record; rarely needs setting |
| `analytics_db_prefix` | `<dbLoginPrefix>-analytics` | main DB name; raw shards are `<prefix>_raw_<yyyy>_<mm>`. Unset: an existing `analytics_<slug>` DB is kept, else `<dbLoginPrefix>-analytics` (`<slug>-analytics` without a login prefix) |
| `analytics_raw_retention_months` | `13` | raw month shards older than this are dropped (rollups kept forever) |
| `analytics_respect_dnt` | `true` | exclude hits with `DNT: 1` or `Sec-GPC: 1` from tracking |
| `analytics_ignore_ips` | — | comma-separated IPs/CIDRs (v4 and v6) |
| `analytics_trust_headers` | `auto` | `auto`: Cloudflare's IP/geo headers only from a Cloudflare address (socket peer, or the local proxy's `X-Real-IP`/last XFF hop); `cloudflare`: always; `all`: every header as sent (old behaviour) |
| `analytics_geo_source` | `auto` | `auto` (CDN header, else browser time zone → country via `server/engine/tz-country.ts`), `header` (Cloudflare / CloudFront / Vercel country, region and city headers), `timezone`, or `none` |
| `analytics_aggregator_enabled` | `true` | set `false` on instances that shouldn't aggregate |
| `analytics_persistent_id` | `false` | accept the opt-in first-party id (needs consent; also set `public.analytics.persistentId`) |
| `analytics_max_scan_days` | `31` | upper bound for filtered queries, reports and sessions |

Most of these can be edited under Settings → Engine (not the db prefix or the site id).

## Privacy model

- Standard collection is cookieless. Visitor = `sha256(dailySalt | site | ip | ua)`, truncated to 64 bits. Salts are random per site-local day and deleted after 2 days.
- IP and raw user agent are never stored. Only browser/OS/device buckets, CDN country/region/city, screen and language are kept.
- Visitors are unique per day. Range totals are the sum of daily uniques (Fathom/Plausible model).
- Cross-day features (retention, multi-day attribution) work only with `identify(id)` or the opt-in persistent id.
- Bots (crawler, preview, headless and script UAs) are dropped server-side.

Set `runtimeConfig.analytics.reportGpcPageviews` to `true` in both builds to show anonymous Global Privacy Control pageviews separately. This option defaults to off and applies only when `analytics_respect_dnt` is enabled. Requests carrying `DNT: 1` are always dropped in that mode, including those with both signals. The counter stores only a site-local day and total. It never uses the visitor hash or raw event queue. Resetting the site also removes its counters.

Authenticated Overview checks every 30 seconds and displays the total for unfiltered calendar days. Filters, experiments and rolling 24-hour ranges have no corresponding anonymous breakdown. Realtime checks every 10 seconds and displays today's count separately from its 30-minute report. Polling pauses while the tab is hidden. Public shares and external APIs exclude the count. Settings diagnostics are per process.

## Content experiment results

The A/B testing panel appears when this site has a running test. Direct report links also work after a test stops. Choose **Show all traffic** on the variant comparison to clear the experiment and variant filters while keeping your date range. Open **Analytics → Overview** and choose the named traffic tab under **A/B testing**. The variant control narrows the dashboard cards, chart, map, dimension tables and CSV exports. The comparison always shows both arms. Active and stopped scenarios come from the authenticated Content registry, including runs with zero traffic. Removing a scenario filter restores ordinary traffic totals.

The denominator is the number of distinct browser assignments with a verified exposure in the selected period. A qualifying pageview or named event must carry the same signed run and browser unit. It must occur at or after exposure, within seven days of assignment and before the end of the selected period. Repeated goals count once per browser. New runs have a frozen goal definition. Recent results can change as more browsers complete the goal. Dimension filters restrict the eligible visits. Results require retained raw hits and are bounded by `analytics_max_scan_days`.

### Comparing scenarios across pages

In **Admin → Analytics → Overview**, expand **Compare scenarios** and choose two or three runs. The table shows all four or eight combinations, including those with zero visitors. Its columns follow selection order. Choose a shared conversion goal to see the number and percentage of browsers that converted in each row. The table uses the overview's dates and dimension filters. Its scenario selections are independent of the single-scenario dashboard filter.

A browser enters a row after verified exposures to every selected run within the period. Signed assignments on a common hit connect the per-run browser identifiers. A goal counts once per combination of browser assignments, after the final exposure and within every run's seven-day window. Previously collected raw events carrying those assignments are eligible. Use the single-scenario report to include visitors who only reached one tested page. A combined rate describes visitors who reached every selected test.

Ordinary traffic uses the daily visitor hash. The optional Content integration also issues an independent 90-day HttpOnly assignment cookie for each run. The collector records the browser unit only within its seven-day measurement window. It ignores experiment cookies on cross-origin requests, identification hits and requests carrying DNT or GPC. A signing-key lookup failure leaves ordinary traffic collection available.

## Data model (CouchDB, all admin-only `_security`)

- `<prefix>` (main): `site:<id>`, `agg:<site>:<yyyymmdd>` (day rollups), `gpc:<site>:<yyyymmdd>` (optional anonymous counter), `imp:<site>:<yyyymmdd>` (imported Fathom rollups), `salt:<day>`, `state:<site>`, `lock:aggregator`, `segment:*`, `report:*`, `apikey:<sha256>`, `pixel:<token>`, `link:<slug>`.
- `<prefix>_raw_<yyyy>_<mm>`: raw hits with id `<site>:<ts13>:<rand>`. Ids sort by time per site, so every read is an `_all_docs` range and no views are needed.
- The aggregator is a Nitro plugin that runs every 60 s while holding a CouchDB lease (released on shutdown). It recomputes today's rollup from an in-memory tail of today's events, finalises yesterday after a 3 h margin, backfills missed days (3 per tick), and runs retention and salt purges hourly.
- The Pages report reads individual paths from daily rollups. For days above the dimension limit, the aggregator stores the remaining paths in a JSON attachment on that same revision. Older compacted days use retained raw events when available. The report identifies views whose original paths have expired. Imported named paths remain available for unfiltered day ranges.
- Unfiltered dashboards read rollups. Filters, "last 24 hours", reports and sessions scan raw events, bounded by `analytics_max_scan_days`.

## HTTP surface

| Route | Auth | Purpose |
|---|---|---|
| `POST /api/stats` (+ `OPTIONS`) | public; CORS for registered domains | ingestion (JSON or `text/plain`) |
| `GET /a.js` | public | standalone tracker for non-Nuxt sites (`data-cfa-event` attributes, `cfa.track/identify`) |
| `/api/analytics/admin/**` | CouchDB session; `admin`, or a role in `site.allowedRoles` | dashboard API |
| `/api/analytics/share/:token/**` | share token | read-only dashboard API |
| `/api/analytics/v1/**` | `Authorization: Bearer cfa_…` | read-only REST API |
| `GET /api/analytics/p/:token.gif` | public | tracking pixel (`pixel-view` event) |
| `GET /l/:slug` | public | tracked short link (`link-click` event, then 302) |

Admin pages: `/admin/analytics` (overview), `/realtime`, `/events`, `/sessions`, `/reports`, `/settings`, `/tools` (pixels, links, import), `/api-keys`, and the public `/admin/analytics/share/:token`. The share page lives under `/admin` because that prefix is reserved by the content layer, so its catch-all never claims it. It needs no login.

## Client additions

- `useAnalytics().identify(id?, data?)`: attaches an app user id to later hits and sends session properties.
- `runtimeConfig.public.analytics.persistentId`: opt-in localStorage id (`cfa.pid`).
- `runtimeConfig.public.analytics.autoCapture.{outbound, downloads, downloadExtensions}`: automatic `outbound-link-click` and `file-download` events.
- `runtimeConfig.public.analytics.tag`: tag every hit (A/B variant, deploy, …). Also `includeTitle`, `sendReferrer`, `debug`.
- Revenue: send events with `revenue` (number) and `currency` (ISO code) properties.

## Excluded paths

Excluded paths live only on the website record (Settings → Website → Excluded paths; defaults for new sites `/admin*`, `/login`, `/builder`, `/builder/*`, `/k` and `/k/*`). The browser client skips Builder's live preview (`?inline-preview`), the component preview shell and its render frame. These previews send no pageviews, events or identity data, even after internal navigation. The old `umami_excluded_paths` `_config` key is no longer read.

## Testing

- Unit: `cd layers && npx vitest run --config vitest.config.ts analytics`
- CouchDB integration (throwaway DB prefix, cleaned up afterwards): `ANALYTICS_IT=1 COUCHDB_ADMIN_AUTH=… npx vitest run --config vitest.config.ts analytics/server/engine/integration`

## Theming

The dashboard UI uses the admin workspace's light look: white cards, gray-200 borders and an orange accent. It never follows the OS dark-mode setting by itself. Dark mode only applies when the workspace opts in: a `dark` class or `data-theme="dark"` on any ancestor, for example via `appConfig.adminWorkspace.themeClass`. All colors, including the ApexCharts palette, come from the `--cfa-*` tokens in `admin/components/AnalyticsFrame.vue`.
