import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineConfig } from "./config";

const sessionMock = vi.hoisted(() => ({ getSession: vi.fn() }));
const configMock = vi.hoisted(() => ({ resolveEngineConfig: vi.fn() }));

vi.mock("#database/utils/couchdb", async original => ({
  ...await original<typeof import("#database/utils/couchdb")>(),
  getSession: sessionMock.getSession,
}));
vi.mock("./config", async original => ({
  ...await original<typeof import("./config")>(),
  resolveEngineConfig: configMock.resolveEngineConfig,
}));

import { buildAdminContext, coreAdminRoutes } from "./admin-routes";
import { dispatch } from "./router";

const config: EngineConfig = {
  slug: "test",
  section: "cf_env_test",
  loaded: true,
  defaultSiteId: "website",
  dbPrefix: "test-analytics",
  dbPrefixSource: "default",
  rawRetentionMonths: 13,
  respectDnt: true,
  ignoreIps: [],
  geoSource: "auto",
  trustHeaders: "auto",
  aggregatorEnabled: true,
  persistentId: false,
  maxScanDays: 31,
};

const statusRequest = (session: unknown) => {
  sessionMock.getSession.mockResolvedValue(session);
  const event = {
    context: {},
    path: "/api/analytics/admin/status",
    node: { req: { method: "GET", headers: { cookie: "AuthSession=test-token" } } },
  };
  return dispatch(event as any, "status", coreAdminRoutes, (base, route) => buildAdminContext(base, route));
};

beforeEach(() => {
  configMock.resolveEngineConfig.mockResolvedValue(config);
  sessionMock.getSession.mockReset();
});

describe("GET /api/analytics/admin/status", () => {
  it.each([
    ["anonymous", null],
    ["signed-in user", { ok: true, userCtx: { name: "viewer", roles: ["viewer"] } }],
    ["editor", { ok: true, userCtx: { name: "editor", roles: ["editor"] } }],
  ])("returns the standard 404 for %s", async (_label, session) => {
    await expect(statusRequest(session)).rejects.toMatchObject({
      statusCode: 404,
      statusMessage: "Not found",
    });
  });

  it("returns internal status to admins", async () => {
    const result = await statusRequest({ ok: true, userCtx: { name: "admin", roles: ["admin"] } });
    expect(result).toMatchObject({
      slug: "test",
      section: "cf_env_test",
      configLoaded: true,
      siteId: "website",
      database: "test-analytics",
      user: { name: "admin", isAdmin: true },
    });
  });
});
