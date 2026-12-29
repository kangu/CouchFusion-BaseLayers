import { getHeader, type H3Event, useRuntimeConfig } from "#database/http";

// The browser name can be host-bound. CouchDB always uses AuthSession internally.
export function browserSessionName(config: Record<string, any> | null | undefined) {
  return config?.authHostCookie === true ? "__Host-AuthSession" : "AuthSession";
}

export function readBrowserSession(event: H3Event): string | undefined {
  const name = browserSessionName(useRuntimeConfig(event));
  const parts = (getHeader(event, "cookie") || "").split(";");
  for (const part of parts) {
    const pair = part.trim();
    if (pair.startsWith(name + "=")) return pair.slice(name.length + 1) || undefined;
  }
}
