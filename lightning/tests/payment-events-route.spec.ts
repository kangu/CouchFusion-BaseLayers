import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listenTestHandler, testRequest } from "../../_tests/utils/http";

const getDocumentMock = vi.fn();
const getSessionMock = vi.fn();
const subscribeMock = vi.fn();

vi.mock("#database/utils/couchdb", () => ({
  getDocument: getDocumentMock,
  getSession: getSessionMock,
}));

vi.mock("../server/utils/payment-event-bus", () => ({
  paymentEventBus: {
    subscribe: subscribeMock,
  },
}));

const createMockEvent = (options: { path?: string; headers?: Record<string, string> } = {}) =>
  testRequest({ url: options.path || "/api/lightning/events?invoiceId=inv_123", headers: options.headers });

async function readFirstEvent(path: string) {
  const handler = (await import("../server/api/lightning/events.get")).default;
  const { server, url } = await listenTestHandler(handler);
  try {
    const response = await fetch(url + path, {
      headers: { cookie: "AuthSession=session-token" },
      signal: AbortSignal.timeout(3000),
    });
    expect(response.status).toBe(200);
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let data = "";
    while (!data.includes("\n\n")) {
      const { value, done } = await reader.read();
      if (done) break;
      data += value;
    }
    await reader.cancel();
    return data;
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

describe("payment events SSE route", () => {
  beforeEach(() => {
    getDocumentMock.mockReset();
    getSessionMock.mockReset();
    subscribeMock.mockReset();
    subscribeMock.mockReturnValue(vi.fn());

    (globalThis as any).useRuntimeConfig = () => ({
      dbLoginPrefix: "bv-",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("rejects unauthenticated requests", async () => {
    getSessionMock.mockResolvedValue(null);

    const handler = (await import("../server/api/lightning/events.get")).default;
    const { event } = createMockEvent();

    await expect(handler(event)).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(subscribeMock).not.toHaveBeenCalled();
  });

  it("requires an invoiceId or orderId scope", async () => {
    getSessionMock.mockResolvedValue({ userCtx: { name: "alice", roles: [] } });

    const handler = (await import("../server/api/lightning/events.get")).default;
    const { event } = createMockEvent({
      path: "/api/lightning/events",
      headers: { cookie: "AuthSession=session-token" },
    });

    await expect(handler(event)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("rejects subscriptions for another user's invoice", async () => {
    getSessionMock.mockResolvedValue({ userCtx: { name: "alice", roles: [] } });
    getDocumentMock.mockResolvedValue({
      _id: "invoice-inv_123",
      invoiceData: { invoiceId: "inv_123" },
      userName: "bob",
    });

    const handler = (await import("../server/api/lightning/events.get")).default;
    const { event } = createMockEvent({
      headers: { cookie: "AuthSession=session-token" },
    });

    await expect(handler(event)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(subscribeMock).not.toHaveBeenCalled();
  });

  it("subscribes matching invoice owners and writes the ready event", async () => {
    getSessionMock.mockResolvedValue({ userCtx: { name: "alice", roles: [] } });
    getDocumentMock.mockResolvedValue({
      _id: "invoice-inv_123",
      invoiceData: { invoiceId: "inv_123" },
      orderId: "purchase_123",
      userName: "alice",
    });

    const data = await readFirstEvent("/api/lightning/events?invoiceId=inv_123");
    expect(data).toContain("event: ready");
    expect(subscribeMock).toHaveBeenCalledWith(
      { invoiceId: "inv_123", orderId: "purchase_123", userName: "alice" },
      expect.any(Function),
      { replay: true },
    );
  });

  it("unsubscribes when the request closes", async () => {
    const unsubscribe = vi.fn();
    subscribeMock.mockReturnValue(unsubscribe);
    getSessionMock.mockResolvedValue({ userCtx: { name: "alice", roles: [] } });
    getDocumentMock.mockResolvedValue({
      _id: "purchase_123",
      userName: "alice",
    });

    await readFirstEvent("/api/lightning/events?orderId=purchase_123");
    await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(1));
  });
});
