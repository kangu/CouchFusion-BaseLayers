import { beforeEach, describe, expect, it, vi } from "vitest";
import { testRequest } from "../../utils/http";
import { buildEngineConfig } from "../../../analytics/server/engine/config";
import { collectHit } from "../../../analytics/server/engine/collector";
import { countGpcPageview } from "../../../analytics/server/engine/gpc-pageviews";
import { getDailySalt, visitorHash } from "../../../analytics/server/engine/identity";
import { enqueueRawEvent } from "../../../analytics/server/engine/queue";
import { ensureAppSite, sanitizeSite } from "../../../analytics/server/engine/sites";
import { upsertDoc } from "../../../analytics/server/engine/couch";

vi.mock("../../../analytics/server/engine/identity", () => ({ getDailySalt: vi.fn(async () => "salt"), visitorHash: vi.fn(() => "visitor") }));
vi.mock("../../../analytics/server/engine/queue", () => ({ enqueueRawEvent: vi.fn(() => true) }));
vi.mock("../../../analytics/server/engine/sites", async original => ({
  ...await original<typeof import("../../../analytics/server/engine/sites")>(), ensureAppSite: vi.fn(),
}));
vi.mock("../../../analytics/server/engine/couch", async original => ({
  ...await original<typeof import("../../../analytics/server/engine/couch")>(), upsertDoc: vi.fn(),
}));

const config = { ...buildEngineConfig("example", {}), reportGpcPageviews: true };
const site = sanitizeSite({ id: "example", domains: ["example.test"], timezone: "Europe/Bucharest", excludedPaths: ["/admin*"] });
const ua = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/150.0.0.0 Mobile Safari/537.36";
const now = Date.UTC(2026, 11, 28, 22, 30);
const body = { type: "event", payload: { hostname: "example.test", url: "/install?utm_source=private", pid: "private-id", id: "account" } };
const gpc = { "sec-gpc": "1" };

async function send(headers: Record<string, string>, data: unknown = body, options = config) {
  const { event, socket } = testRequest({ method: "POST", url: "/api/stats", peer: "192.0.2.3", headers: { "user-agent": ua, ...headers } });
  try {
    return await collectHit(event, data, options, now);
  } finally {
    socket.destroy();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ensureAppSite).mockReset().mockResolvedValue(site);
});

describe("GPC pageview totals", () => {
  it("counts only a site-local day and never builds an identity or raw event", async () => {
    await send(gpc);
    expect(upsertDoc).toHaveBeenCalledTimes(1);
    const [db, key, increment] = vi.mocked(upsertDoc).mock.calls[0]!;
    expect(db).toBe("example-analytics");
    expect(key).toBe("gpc:example:20261229");
    expect(increment(null)).toEqual({ _id: key, pageviews: 1 });
    expect(increment({ _id: key, pageviews: 2 })).toEqual({ _id: key, pageviews: 3 });
    expect(getDailySalt).not.toHaveBeenCalled();
    expect(visitorHash).not.toHaveBeenCalled();
    expect(enqueueRawEvent).not.toHaveBeenCalled();
  });

  it("keeps the existing default and always excludes DNT when both signals are set", async () => {
    expect(await send(gpc, body, { ...config, reportGpcPageviews: false })).toBe("dnt");
    expect(await send({ ...gpc, dnt: "1" })).toBe("dnt");
    expect(await send({ dnt: "1" })).toBe("dnt");
    expect(upsertDoc).not.toHaveBeenCalled();
    expect(getDailySalt).not.toHaveBeenCalled();
    expect(enqueueRawEvent).not.toHaveBeenCalled();
  });

  it("honours collection rules and never counts events, identifies, previews or invalid requests as pageviews", async () => {
    await send(gpc, { ...body, type: "identify" });
    await send(gpc, { ...body, type: "invalid" });
    await send(gpc, { payload: {} });
    await send(gpc, { payload: { url: {} } });
    await send(gpc, { payload: { pathname: "   " } });
    for (const patch of [{ name: "button" }, { url: "/admin/analytics" }, { hostname: "other.example" }, { url: "/?inline-preview=1" }]) {
      await send(gpc, { payload: { ...body.payload, ...patch } });
    }
    await send({ ...gpc, "user-agent": "Googlebot/2.1" });
    await send(gpc, body, { ...config, loaded: false });
    await send(gpc, body, { ...config, ignoreIps: buildEngineConfig("example", { analytics_ignore_ips: "192.0.2.3" }).ignoreIps });
    vi.mocked(ensureAppSite).mockResolvedValueOnce({ ...site, enabled: false });
    await send(gpc);
    expect(upsertDoc).not.toHaveBeenCalled();
    expect(getDailySalt).not.toHaveBeenCalled();
    expect(enqueueRawEvent).not.toHaveBeenCalled();
  });

  it("batches pending requests and recovers after a failed write", async () => {
    let fail!: (error: Error) => void;
    vi.mocked(upsertDoc).mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    const first = countGpcPageview(config, site, now);
    await Promise.resolve();
    expect(upsertDoc).toHaveBeenCalledTimes(1);
    const next = [countGpcPageview(config, site, now), countGpcPageview(config, site, now)];
    fail(new Error("Offline"));
    await expect(first).rejects.toThrow("Offline");
    await Promise.all(next);
    expect(upsertDoc).toHaveBeenCalledTimes(2);
    expect(vi.mocked(upsertDoc).mock.calls[1]![2](null)).toEqual({ _id: "gpc:example:20261229", pageviews: 2 });
  });

  it("continues to store an ordinary mobile visit once", async () => {
    expect(await send({})).toBe("stored");
    expect(upsertDoc).not.toHaveBeenCalled();
    expect(enqueueRawEvent).toHaveBeenCalledTimes(1);
    expect(enqueueRawEvent).toHaveBeenCalledWith(config, expect.objectContaining({ t: "pv", dv: "mobile", p: "/install" }));
  });
});
