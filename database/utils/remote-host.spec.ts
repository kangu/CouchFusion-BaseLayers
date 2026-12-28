import { describe, expect, it } from "vitest";
import {
  isRemoteHostAllowed,
  isTailscaleHost,
  normalizeRemoteHost,
  parseAllowedRemoteHosts,
  REMOTE_HOST_ALLOWLIST_ERROR,
  REMOTE_HOST_ERROR,
  validateRemoteHost,
} from "./remote-host";

describe("normalizeRemoteHost", () => {
  it("keeps https addresses and trims trailing slashes", () => {
    expect(normalizeRemoteHost(" https://db.example.com// ")).toBe("https://db.example.com");
    expect(normalizeRemoteHost("https://db.example.com:5984/")).toBe("https://db.example.com:5984");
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

  it("rejects other protocols, credentials, paths, queries and fragments", () => {
    expect(normalizeRemoteHost("ftp://x.ts.net")).toBe("");
    expect(normalizeRemoteHost("https://user:pass@db.example.com")).toBe("");
    expect(normalizeRemoteHost("https://db.example.com/prefix")).toBe("");
    expect(normalizeRemoteHost("https://db.example.com?x=1")).toBe("");
    expect(normalizeRemoteHost("https://db.example.com#frag")).toBe("");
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

describe("parseAllowedRemoteHosts", () => {
  it("splits comma/whitespace separated hosts with optional ports", () => {
    expect(parseAllowedRemoteHosts("db.example.com, https://sync.example.org:5984\n[2001:db8::1]:5984")).toEqual([
      { hostname: "db.example.com", port: "" },
      { hostname: "sync.example.org", port: "5984" },
      { hostname: "[2001:db8::1]", port: "5984" },
    ]);
  });

  it("accepts arrays and preserves explicit default ports", () => {
    expect(parseAllowedRemoteHosts(["db.example.com", "https://sync.example.org:443"])).toEqual([
      { hostname: "db.example.com", port: "" },
      { hostname: "sync.example.org", port: "443" },
    ]);
  });

  it("ignores malformed entries (fail closed) and non-http schemes", () => {
    expect(
      parseAllowedRemoteHosts(
        "https://user:pass@db.example.com db.example.com/path db.example.com?q=1 db.example.com#frag ftp://x.example.com :5984 ,,,",
      ),
    ).toEqual([]);
    expect(parseAllowedRemoteHosts(undefined)).toEqual([]);
    expect(parseAllowedRemoteHosts(42)).toEqual([]);
  });
});

describe("isRemoteHostAllowed", () => {
  it("fails closed when the allowlist is empty or malformed", () => {
    expect(isRemoteHostAllowed("https://db.example.com", "")).toBe(false);
    expect(isRemoteHostAllowed("https://db.example.com", "  , ")).toBe(false);
    expect(isRemoteHostAllowed("https://db.example.com", "https://user:pass@db.example.com")).toBe(false);
  });

  it("matches hostnames case-insensitively and ignores a trailing dot", () => {
    expect(isRemoteHostAllowed("https://DB.Example.com", "db.example.com.")).toBe(true);
  });

  it("allows any port when the entry has no port, and only that port otherwise", () => {
    expect(isRemoteHostAllowed("https://db.example.com:5984", "db.example.com")).toBe(true);
    expect(isRemoteHostAllowed("https://db.example.com:5984", "db.example.com:5984")).toBe(true);
    expect(isRemoteHostAllowed("https://db.example.com:5985", "db.example.com:5984")).toBe(false);
    expect(isRemoteHostAllowed("https://db.example.com", "db.example.com:443")).toBe(true);
    expect(isRemoteHostAllowed("https://db.example.com:5985", "db.example.com:443")).toBe(false);
  });

  it("does not match a different host or a subdomain", () => {
    expect(isRemoteHostAllowed("https://evil.example.com", "db.example.com")).toBe(false);
    expect(isRemoteHostAllowed("https://db.example.com.evil.test", "db.example.com")).toBe(false);
    expect(isRemoteHostAllowed("not a url", "db.example.com")).toBe(false);
  });
});

describe("validateRemoteHost", () => {
  it("requires a valid address and an allowlisted host", () => {
    expect(validateRemoteHost("https://db.example.com", "db.example.com")).toEqual({
      ok: true,
      url: "https://db.example.com",
    });
    expect(validateRemoteHost("http://db.example.com", "db.example.com")).toEqual({
      ok: false,
      statusMessage: REMOTE_HOST_ERROR,
    });
    expect(validateRemoteHost("https://db.example.com", "other.example.com")).toEqual({
      ok: false,
      statusMessage: REMOTE_HOST_ALLOWLIST_ERROR,
    });
    expect(validateRemoteHost("https://db.example.com", "")).toEqual({
      ok: false,
      statusMessage: REMOTE_HOST_ALLOWLIST_ERROR,
    });
  });
});
