import { describe, expect, it } from "vitest";
import {
  DEFAULT_TRUSTED_PROXY_CIDRS,
  ipMatchesCidrs,
  normalizeIp,
  parseCidrList,
  parseTrustedProxies,
  resolveClientAddress,
} from "./client-address";

type AddressEvent = Parameters<typeof resolveClientAddress>[0];

// Minimal H3 v1 event shape consumed by getPeerAddress/getRequestHeader.
const testRequest = (options: { headers?: Record<string, string>; peer?: string | null } = {}) => ({
  event: {
    node: {
      req: {
        headers: options.headers ?? {},
        socket: options.peer ? { remoteAddress: options.peer } : undefined,
      },
    },
  } as unknown as AddressEvent,
});

describe("client address resolution", () => {
  it("normalizes IPv4, IPv6 and IPv4-mapped IPv6 addresses", () => {
    expect(normalizeIp("203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeIp("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeIp("::ffff:cb00:7107")).toBe("203.0.113.7");
    expect(normalizeIp("2001:0db8:0000:0000:0000:0000:0000:0001")).toBe("2001:db8::1");
    expect(normalizeIp("::1")).toBe("::1");
    expect(normalizeIp("not-an-ip")).toBeNull();
  });

  it("matches CIDR lists including IPv4-mapped peers", () => {
    const local = parseCidrList(DEFAULT_TRUSTED_PROXY_CIDRS);
    expect(ipMatchesCidrs("127.0.0.1", local)).toBe(true);
    expect(ipMatchesCidrs("::ffff:127.0.0.1", local)).toBe(true);
    expect(ipMatchesCidrs("10.20.30.40", local)).toBe(true);
    expect(ipMatchesCidrs("192.168.1.5", local)).toBe(true);
    expect(ipMatchesCidrs("::1", local)).toBe(true);
    expect(ipMatchesCidrs("fd00::1", local)).toBe(true);
    expect(ipMatchesCidrs("203.0.113.7", local)).toBe(false);
    expect(ipMatchesCidrs("2001:db8::1", local)).toBe(false);
    expect(parseCidrList("bad,10.0.0.0/33,10.0.0.0/8")).toEqual([
      { value: BigInt(0x0a000000), bits: 32, prefix: 8 },
    ]);
  });

  it("trusts X-Real-IP only from a configured proxy peer", () => {
    const fromProxy = testRequest({ peer: "127.0.0.1", headers: { "x-real-ip": "203.0.113.10" } });
    expect(resolveClientAddress(fromProxy.event).address).toBe("203.0.113.10");
    expect(resolveClientAddress(fromProxy.event).source).toBe("x-real-ip");

    const fromMappedProxy = testRequest({ peer: "::ffff:10.0.0.2", headers: { "x-real-ip": "203.0.113.11" } });
    expect(resolveClientAddress(fromMappedProxy.event).address).toBe("203.0.113.11");

    const direct = testRequest({ peer: "198.51.100.7", headers: { "x-real-ip": "203.0.113.12" } });
    expect(resolveClientAddress(direct.event)).toEqual({ address: "198.51.100.7", source: "socket" });

    const disabled = testRequest({ peer: "127.0.0.1", headers: { "x-real-ip": "203.0.113.12" } });
    expect(resolveClientAddress(disabled.event, { trustedProxies: "none" })).toEqual({
      address: "127.0.0.1",
      source: "socket",
    });
  });

  it("ignores malformed or multiple X-Real-IP values", () => {
    for (const value of ["not-an-ip", "203.0.113.10, 10.0.0.1", ""]) {
      const request = testRequest({ peer: "127.0.0.1", headers: { "x-real-ip": value } });
      expect(resolveClientAddress(request.event)).toEqual({ address: "127.0.0.1", source: "socket" });
    }
    const noPeer = testRequest({ headers: { "x-real-ip": "203.0.113.10" } });
    expect(resolveClientAddress(noPeer.event)).toEqual({ address: "unknown", source: "socket" });
  });

  it("treats unset trusted proxies as local defaults and allows explicit CIDRs", () => {
    expect(parseTrustedProxies(undefined).length).toBeGreaterThan(0);
    expect(parseTrustedProxies("  ").length).toBeGreaterThan(0);
    expect(parseTrustedProxies("none")).toEqual([]);
    expect(parseTrustedProxies("off")).toEqual([]);
    expect(parseTrustedProxies("203.0.113.0/24")).toHaveLength(1);
    expect(parseTrustedProxies(["10.0.0.0/8", "192.168.0.0/16"])).toHaveLength(2);
  });
});
