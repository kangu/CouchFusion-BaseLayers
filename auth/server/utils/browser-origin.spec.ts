import { afterEach, describe, expect, it, vi } from "vitest";
import type { H3Event } from "#database/http";
import { readBrowserSession } from "#database/utils/browser-session";
import { browserCookie } from "./session-cookie";
import { requireBrowserOrigin } from "./browser-origin";

const origin = "https://admin.example.com";
function request(headers: Record<string, string>) {
  return { node: { req: { headers } } } as H3Event;
}

afterEach(() => vi.unstubAllGlobals());

describe("browser writes", () => {
  it("allows exact origin with or without fetch metadata", () => {
    requireBrowserOrigin(request({ origin }), origin);
    requireBrowserOrigin(request({ origin, "sec-fetch-site": "same-origin" }), origin);
  });

  it.each(["null", "", "https://share.example.com", "https://admin.example.com:8443",
    "https://admin.example.com/", "http://admin.example.com", origin + ", " + origin])(
    "requires the configured origin for %s", value => {
      expect(() => requireBrowserOrigin(request({ origin: value }), origin)).toThrow();
    });

  it("does not accept metadata or proxy headers instead of Origin", () => {
    expect(() => requireBrowserOrigin(request({
      "sec-fetch-site": "same-origin", "x-forwarded-host": "admin.example.com",
    }), origin)).toThrow();
  });

  it.each(["same-site", "cross-site", "none"])("rejects conflicting metadata %s", site => {
    expect(() => requireBrowserOrigin(request({ origin, "sec-fetch-site": site }), origin)).toThrow();
  });
});

describe("browser session names", () => {
  const config = { authHostCookie: true };
  it("keeps the expiry and browser security attributes on HTTPS", () => {
    const cookie = "AuthSession=test; Path=/; Max-Age=600; HttpOnly; SameSite=Lax";
    expect(browserCookie(cookie, config)).toBe("__Host-" + cookie + "; Secure");
    expect(browserCookie(cookie + "; Secure", config)).toBe("__Host-" + cookie + "; Secure");
    expect(browserCookie(cookie, {})).toBe(cookie);
  });

  it("reads only the configured cookie even if both names are present", () => {
    const both = request({ cookie: "AuthSession=legacy; __Host-AuthSession=bound" });
    vi.stubGlobal("useRuntimeConfig", () => config);
    expect(readBrowserSession(both)).toBe("bound");
    expect(readBrowserSession(request({ cookie: "AuthSession=legacy" }))).toBeUndefined();
    vi.stubGlobal("useRuntimeConfig", () => ({}));
    expect(readBrowserSession(both)).toBe("legacy");
  });
});
