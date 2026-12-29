import { createError, getHeader, type H3Event } from "#database/http";

// Compare the serialized origin verbatim. Neither Host nor forwarded headers
// establish which browser origins the application trusts.
export function requireBrowserOrigin(event: H3Event, expected: string) {
  const site = getHeader(event, "sec-fetch-site");
  if (!expected || expected === "null" || getHeader(event, "origin") !== expected ||
      (site !== undefined && site !== "same-origin")) {
    throw createError({ statusCode: 403, statusMessage: "Same-origin request required" });
  }
}
