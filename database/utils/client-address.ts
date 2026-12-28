/**
 * Client address resolution for rate limits and audit logs.
 *
 * Forwarding headers are only trusted when the immediate socket peer is in the
 * configured proxy list. By default that list contains loopback and private
 * addresses (a reverse proxy on the same host or private network). Set the
 * configured value to `none` to ignore every forwarding header.
 */
import { getPeerAddress, getRequestHeader, type H3Event } from "#database/http";

export const DEFAULT_TRUSTED_PROXY_CIDRS =
  "127.0.0.0/8,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16,fc00::/7,fe80::/10";

export interface ParsedIp {
  value: bigint;
  bits: 32 | 128;
}

export interface ParsedCidr extends ParsedIp {
  prefix: number;
}

const parseIpv4 = (ip: string): bigint | null => {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = BigInt(0);
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = (value << BigInt(8)) + BigInt(n);
  }
  return value;
};

const parseIpv6 = (raw: string): bigint | null => {
  let address = raw.toLowerCase();
  const zone = address.indexOf("%");
  if (zone >= 0) address = address.slice(0, zone);
  // IPv4-mapped tail, e.g. ::ffff:1.2.3.4
  const lastColon = address.lastIndexOf(":");
  const tail = address.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIpv4(tail);
    if (v4 === null) return null;
    const hi = Number(v4 >> BigInt(16)).toString(16);
    const lo = Number(v4 & BigInt(0xffff)).toString(16);
    address = `${address.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  let value = BigInt(0);
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    value = (value << BigInt(16)) + BigInt(parseInt(group, 16));
  }
  return value;
};

export const parseIp = (raw: string): ParsedIp | null => {
  let ip = raw.trim();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  if (!ip) return null;
  if (ip.includes(":")) {
    const value = parseIpv6(ip);
    if (value === null) return null;
    // Normalize IPv4-mapped IPv6 to plain IPv4 so v4 rules and keys match.
    if (value >> BigInt(32) === BigInt(0xffff)) {
      return { value: value & BigInt(0xffffffff), bits: 32 };
    }
    return { value, bits: 128 };
  }
  const v4 = parseIpv4(ip);
  return v4 === null ? null : { value: v4, bits: 32 };
};

const formatIpv4 = (value: bigint): string =>
  [24n, 16n, 8n, 0n].map((shift) => Number((value >> shift) & BigInt(0xff))).join(".");

const formatIpv6 = (value: bigint): string => {
  const groups: number[] = [];
  for (let shift = 112n; shift >= 0n; shift -= 16n) {
    groups.push(Number((value >> shift) & BigInt(0xffff)));
  }
  let bestStart = -1;
  let bestLength = 0;
  for (let i = 0; i < groups.length; ) {
    if (groups[i] !== 0) {
      i += 1;
      continue;
    }
    let end = i;
    while (end < groups.length && groups[end] === 0) end += 1;
    if (end - i > bestLength) {
      bestStart = i;
      bestLength = end - i;
    }
    i = end;
  }
  if (bestLength < 2) return groups.map((group) => group.toString(16)).join(":");
  const left = groups.slice(0, bestStart).map((group) => group.toString(16)).join(":");
  const right = groups.slice(bestStart + bestLength).map((group) => group.toString(16)).join(":");
  return `${left}::${right}`;
};

/** Canonical text form of an IP, or null when it is not an IP address. */
export const normalizeIp = (raw: string | null | undefined): string | null => {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const parsed = parseIp(trimmed);
  if (!parsed) return null;
  return parsed.bits === 32 ? formatIpv4(parsed.value) : formatIpv6(parsed.value);
};

/** Parses a comma-separated list of IPs/CIDRs. Invalid entries are skipped. */
export const parseCidrList = (value: unknown): ParsedCidr[] => {
  const text = Array.isArray(value) ? value.join(",") : typeof value === "string" ? value : "";
  if (!text.trim()) return [];
  return text
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [address = "", prefixText] = entry.split("/");
      const parsed = parseIp(address);
      if (!parsed) return null;
      const prefix = prefixText === undefined ? parsed.bits : Number(prefixText);
      if (!Number.isInteger(prefix) || prefix < 0 || prefix > parsed.bits) return null;
      return { ...parsed, prefix };
    })
    .filter((entry): entry is ParsedCidr => entry !== null);
};

/** Parses the configured trusted-proxy list; empty/unset uses the safe local defaults. */
export const parseTrustedProxies = (value: unknown): ParsedCidr[] => {
  if (value === undefined || value === null) return parseCidrList(DEFAULT_TRUSTED_PROXY_CIDRS);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return parseCidrList(DEFAULT_TRUSTED_PROXY_CIDRS);
    if (trimmed.toLowerCase() === "none" || trimmed.toLowerCase() === "off") return [];
    return parseCidrList(trimmed);
  }
  if (Array.isArray(value)) return value.length ? parseCidrList(value) : parseCidrList(DEFAULT_TRUSTED_PROXY_CIDRS);
  return parseCidrList(DEFAULT_TRUSTED_PROXY_CIDRS);
};

/** True when `ip` falls inside any of the parsed CIDRs. */
export const ipMatchesCidrs = (ip: string, cidrs: ParsedCidr[]): boolean => {
  if (cidrs.length === 0) return false;
  const parsed = parseIp(ip);
  if (!parsed) return false;
  return cidrs.some((cidr) => {
    if (cidr.bits !== parsed.bits) return false;
    const shift = BigInt(cidr.bits - cidr.prefix);
    return parsed.value >> shift === cidr.value >> shift;
  });
};

export interface ClientAddressResult {
  address: string;
  source: "x-real-ip" | "socket";
}

/**
 * Resolves the client address: the socket peer unless that peer is a trusted
 * proxy, in which case a valid single `X-Real-IP` value is used.
 */
export const resolveClientAddress = (
  event: H3Event,
  options: { trustedProxies?: unknown; header?: string } = {},
): ClientAddressResult => {
  const peerRaw = getPeerAddress(event)?.trim();
  const peer = normalizeIp(peerRaw);
  const trustedProxies = parseTrustedProxies(options.trustedProxies);
  if (peer && ipMatchesCidrs(peer, trustedProxies)) {
    const forwarded = normalizeIp(getRequestHeader(event, options.header ?? "x-real-ip"));
    if (forwarded) return { address: forwarded, source: "x-real-ip" };
  }
  return { address: peer ?? peerRaw ?? "unknown", source: "socket" };
};
