import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testRequest } from "../../utils/http";

const { collectHitMock } = vi.hoisted(() => ({ collectHitMock: vi.fn() }));

vi.mock("../../../analytics/server/engine/collector", () => ({ collectHit: collectHitMock }));
vi.mock("../../../analytics/server/engine/cors", () => ({ applyCollectCors: vi.fn() }));
vi.mock("../../../analytics/server/engine/config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../analytics/server/engine/config")>()),
  resolveEngineConfig: vi.fn().mockResolvedValue({ slug: "test" }),
}));

const createPostEvent = (body: unknown) => testRequest({
  method: "POST",
  url: "/api/stats",
  headers: { "content-type": "application/json", "user-agent": "analytics-test" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

describe("analytics stats endpoint", () => {
  beforeEach(() => {
    collectHitMock.mockReset();
    vi.stubGlobal("useRuntimeConfig", () => ({}));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stores every hit locally without any _config keys", async () => {
    collectHitMock.mockResolvedValue("stored");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const handler = (await import("../../../analytics/server/api/stats.post")).default;
    const { event, socket } = createPostEvent({ type: "event", payload: { pathname: "/pricing" } });

    await expect(handler(event)).resolves.toEqual({ ok: true });
    expect(collectHitMock).toHaveBeenCalledTimes(1);
    expect(collectHitMock.mock.calls[0]?.[1]).toMatchObject({ payload: { pathname: "/pricing" } });
    // Nothing leaves the server.
    expect(fetchMock).not.toHaveBeenCalled();
    socket.destroy();
  });

  it("still answers ok when local collection throws", async () => {
    collectHitMock.mockRejectedValue(new Error("couch down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const handler = (await import("../../../analytics/server/api/stats.post")).default;
    const { event, socket } = createPostEvent({ payload: { pathname: "/" } });

    await expect(handler(event)).resolves.toEqual({ ok: true });
    socket.destroy();
  });

  it("rejects a body without a payload object", async () => {
    const handler = (await import("../../../analytics/server/api/stats.post")).default;
    const { event, socket } = createPostEvent({ type: "event" });

    await expect(handler(event)).rejects.toMatchObject({ statusCode: 400 });
    expect(collectHitMock).not.toHaveBeenCalled();
    socket.destroy();
  });
});
