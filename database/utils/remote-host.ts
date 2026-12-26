/**
 * Remote CouchDB address rules for the datasync feature. Shared by the server
 * routes and the admin page so both accept and reject the same addresses.
 *
 * Remote servers must use https://. The one exception is a Tailscale address
 * (MagicDNS `*.ts.net` name or a 100.64.0.0/10 tailnet IP): that traffic is
 * already encrypted end to end by WireGuard, so plain http:// is allowed there.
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

  if (url.protocol === "https:") {
    return withScheme.replace(/\/+$/, "");
  }

  if (url.protocol === "http:" && isTailscaleHost(url.hostname)) {
    return withScheme.replace(/\/+$/, "");
  }

  return "";
};

export const REMOTE_HOST_ERROR =
  "Remote host must use https:// (http:// is only allowed for Tailscale addresses).";
