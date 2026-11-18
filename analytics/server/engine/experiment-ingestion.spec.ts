import { beforeEach, describe, expect, it, vi } from "vitest";
import type { H3Event } from "h3";
import { experimentCookiePrefix, experimentSecret, issueExperimentAssignment } from "./experiment-cookie";
import { attachExperimentAssignments } from "./experiment-ingestion";
import type { RawEvent } from "./types";

vi.mock("./experiment-cookie", async (original) => ({
  ...(await original<typeof import("./experiment-cookie")>()),
  experimentSecret: vi.fn(async () => "site-key"),
}));
const id = "59a95ab0-0a4e-4d40-92d8-9f863e460295";
const now = Date.UTC(2026, 10, 18);
const issued = issueExperimentAssignment(id, "site-key", now);
const cookie = `${experimentCookiePrefix}${id}=${issued.value}`;
const event = (headers: Record<string, string>) => ({ node: { req: { headers } } }) as H3Event;
const hit = (): RawEvent => ({
  _id: "test", t: "pv", ts: now, v: "visitor-day", p: "/success", h: "example.com", ch: "direct", br: "Firefox", os: "Linux", dv: "desktop",
});

beforeEach(() => vi.clearAllMocks());

describe("signed experiment context on ordinary hits", () => {
  it("associates an ordinary goal on another page, bounds clock skew, and rejects edited cookies", async () => {
    const row = hit();
    const headers = { cookie, host: "example.com", origin: "http://example.com" };
    await attachExperimentAssignments(event(headers), row, new Date(now - 500).toISOString());
    expect(row).toMatchObject({ experiments: [{ id, variant: issued.variant, issuedAt: now }], experimentTs: now - 500 });
    const skewed = hit();
    await attachExperimentAssignments(event(headers), skewed, new Date(now - 86400_000).toISOString());
    expect(skewed.experimentTs).toBeUndefined();
    const later = { ...hit(), ts: now + 8 * 86400_000 };
    await attachExperimentAssignments(event(headers), later, undefined);
    expect(later.experiments).toBeUndefined();
    const unsigned = hit();
    await attachExperimentAssignments(event({ ...headers, cookie: cookie + "x" }), unsigned, undefined);
    expect(unsigned.experiments).toBeUndefined();
  });

  it.each([
    { cookie: "other=x" }, { cookie, dnt: "1" }, { cookie, "sec-gpc": "1" },
    { cookie, "sec-fetch-site": "same-site" }, { cookie, "sec-fetch-site": "cross-site" },
    { cookie, origin: "https://other.example" },
  ] as Record<string, string>[])("skips signing-key lookup for private, unrelated and cross-origin hits", async headers => {
    const row = hit();
    await attachExperimentAssignments(event({ host: "example.com", ...headers }), row, undefined);
    expect(row.experiments).toBeUndefined();
    expect(experimentSecret).not.toHaveBeenCalled();
  });
});
