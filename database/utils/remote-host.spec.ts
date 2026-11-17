import { describe, expect, it } from "vitest";
import { isTailscaleHost, normalizeRemoteHost } from "./remote-host";

describe("normalizeRemoteHost", () => {
  it("keeps https addresses and trims trailing slashes", () => {
    expect(normalizeRemoteHost(" https://db.example.com// ")).toBe("https://db.example.com");
  });

  it("treats a bare host as https", () => {
    expect(normalizeRemoteHost("db.example.com")).toBe("https://db.example.com");
  });

  it("allows http for Tailscale MagicDNS names and tailnet IPs", () => {
    expect(normalizeRemoteHost("http://hydra1.tailb7471b.ts.net:5984/")).toBe("http://hydra1.tailb7471b.ts.net:5984");
    expect(normalizeRemoteHost("http://100.83.137.109:5984")).toBe("http://100.83.137.109:5984");
  });

  it("rejects http for everything else", () => {
    expect(normalizeRemoteHost("http://db.example.com")).toBe("");
    expect(normalizeRemoteHost("http://192.168.1.5:5984")).toBe("");
    expect(normalizeRemoteHost("http://100.128.0.1:5984")).toBe("");
    expect(normalizeRemoteHost("http://evil.ts.net.example.com")).toBe("");
    expect(normalizeRemoteHost("http://ts.net@db.example.com")).toBe("");
  });

  it("rejects other protocols and garbage", () => {
    expect(normalizeRemoteHost("ftp://x.ts.net")).toBe("");
    expect(normalizeRemoteHost("")).toBe("");
    expect(normalizeRemoteHost("https://bad host")).toBe("");
  });
});

describe("isTailscaleHost", () => {
  it("matches the 100.64.0.0/10 range only", () => {
    expect(isTailscaleHost("100.64.0.1")).toBe(true);
    expect(isTailscaleHost("100.127.255.254")).toBe(true);
    expect(isTailscaleHost("100.63.0.1")).toBe(false);
    expect(isTailscaleHost("100.128.0.1")).toBe(false);
  });
});
