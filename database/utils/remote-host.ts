/**
 * Remote CouchDB address rules for the datasync feature. Shared by the server
 * routes and the admin page so both accept and reject the same addresses.
 *
 * Remote servers must use https://. The one exception is a Tailscale address
 * (MagicDNS `*.ts.net` name or a 100.64.0.0/10 tailnet IP): that traffic is
 * already encrypted end to end by WireGuard, so plain http:// is allowed there.
 *
 * On the server, the address must also appear in the admin-configured
 * `runtimeConfig.datasync.allowedHosts` allowlist (env
 * `NUXT_DATASYNC_ALLOWED_HOSTS`, comma or whitespace separated). An entry is a
 * hostname or IP with an optional port (`db.example.com:5984`); an entry
 * without a port permits any port on that host. The allowlist is empty by
 * default, so remote sync is disabled until an admin opts in.
 */

/** True for IPv4 addresses in the Tailscale CGNAT range 100.64.0.0/10. */
const isTailnetIPv4 = (hostname: string): boolean => {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) {
    return false;
  }
  const octets = match.slice(1).map(Number);
  if (octets.some((octet) => octet > 255)) {
    return false;
  }
  return octets[0] === 100 && octets[1] !== undefined && octets[1] >= 64 && octets[1] <= 127;
};

/** True for `*.ts.net` MagicDNS names and tailnet IPs. */
export const isTailscaleHost = (hostname: string): boolean => {
  const name = hostname.toLowerCase().replace(/\.$/, "");
  return name.endsWith(".ts.net") || isTailnetIPv4(name);
};

const normalizeHostname = (value: string): string =>
  value.trim().toLowerCase().replace(/\.$/, "");

/**
 * Returns the cleaned address (no trailing slash) or "" when it is not allowed.
 * A bare "db.example.com" means https://db.example.com.
 */
export const normalizeRemoteHost = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return "";
  }

  if (url.username || url.password || url.search || url.hash || !/^\/+$/.test(url.pathname)) {
    return "";
  }

  if (url.protocol === "https:") {
    return url.origin;
  }

  if (url.protocol === "http:" && isTailscaleHost(url.hostname)) {
    return url.origin;
  }

  return "";
};

export const REMOTE_HOST_ERROR =
  "Remote host must use https:// (http:// is only allowed for Tailscale addresses).";

export const REMOTE_HOST_ALLOWLIST_ERROR =
  "Remote host is not in the configured datasync allowlist (NUXT_DATASYNC_ALLOWED_HOSTS).";

export interface AllowedRemoteHost {
  hostname: string;
  /** Empty means any port on this host is allowed. */
  port: string;
}

const splitAllowlistEntries = (value: unknown): string[] => {
  const raw = Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : typeof value === "string"
      ? [value]
      : [];
  return raw.flatMap((entry) => entry.split(/[\s,]+/)).map((entry) => entry.trim()).filter(Boolean);
};

/** Parses the runtime-config allowlist; malformed entries are ignored (fail closed). */
export const parseAllowedRemoteHosts = (value: unknown): AllowedRemoteHost[] => {
  const allowed: AllowedRemoteHost[] = [];
  for (const entry of splitAllowlistEntries(value)) {
    const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(entry);
    if (scheme && !/^https?$/i.test(scheme[1]!)) {
      continue;
    }
    const hostPart = scheme ? entry.slice(scheme[0].length) : entry;
    let url: URL;
    try {
      // Parse with a neutral scheme so an explicit :443 is preserved as a port.
      url = new URL(`http://${hostPart}`);
    } catch {
      continue;
    }
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/+$/.test(url.pathname) ||
      !url.hostname
    ) {
      continue;
    }
    const hostname = normalizeHostname(url.hostname);
    const port = url.port;
    if (!hostname) {
      continue;
    }
    allowed.push({ hostname, port });
  }
  return allowed;
};

/** True when a normalized remote host matches the configured allowlist. */
export const isRemoteHostAllowed = (normalizedHost: string, allowedHosts: unknown): boolean => {
  const allowed = parseAllowedRemoteHosts(allowedHosts);
  if (!allowed.length) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(normalizedHost);
  } catch {
    return false;
  }
  const hostname = normalizeHostname(url.hostname);
  const effectivePort = url.port || (url.protocol === "https:" ? "443" : "80");
  return allowed.some((entry) =>
    entry.hostname === hostname && (entry.port === "" || entry.port === effectivePort),
  );
};

export type RemoteHostValidation =
  | { ok: true; url: string }
  | { ok: false; statusMessage: string };

/** Validates syntax, scheme and the admin allowlist for a remote sync host. */
export const validateRemoteHost = (value: string, allowedHosts: unknown): RemoteHostValidation => {
  const url = normalizeRemoteHost(value);
  if (!url) {
    return { ok: false, statusMessage: REMOTE_HOST_ERROR };
  }
  if (!isRemoteHostAllowed(url, allowedHosts)) {
    return { ok: false, statusMessage: REMOTE_HOST_ALLOWLIST_ERROR };
  }
  return { ok: true, url };
};
