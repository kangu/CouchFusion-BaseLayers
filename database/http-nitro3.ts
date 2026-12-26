// Use the host's server runtime, even when the shared layers have H3 v1
// installed for tests or other consumers.
import { createError, serverFetch, useRuntimeConfig as runtimeConfig } from "nuxt/server";
import { getRequestIP, type H3Event } from "nitro/h3";

export {
  createError, getCookie, getQuery, getRequestHeader, getRequestHeader as getHeader,
  getRequestProtocol, getRequestURL, getRouterParam, readBody,
  sendRedirect, setCookie, setResponseStatus, useAppConfig,
} from "nuxt/server";
export {
  createEventStream, defineHandler as defineEventHandler, getRequestIP,
  readMultipartFormData, readRawBody, type H3Event,
} from "nitro/h3";

export function setRequestCookieHeader(event: H3Event, value: string) {
  event.req.headers.set("cookie", value);
}

export const useRuntimeConfig = (_event?: H3Event) => runtimeConfig();
export const getPeerAddress = (event: H3Event) =>
  event.req.runtime?.node?.req.socket.remoteAddress ?? getRequestIP(event);

export const getMethod = (event: H3Event) => event.req.method;
export const getBodyReader = (event: H3Event) => event.req.body?.getReader();
export const setResponseHeader = (event: H3Event, name: string, value: string) =>
  event.res.headers.set(name, value);
export { setResponseHeader as setHeader, setResponseHeaders as setHeaders };

export function setResponseHeaders(event: H3Event, headers: Record<string, string>) {
  for (const [name, value] of Object.entries(headers)) setResponseHeader(event, name, value);
}

export async function fetchInternal<T>(event: H3Event, path: string): Promise<T> {
  // serverFetch forwards the incoming session but returns a raw Response.
  const response = await serverFetch(event, path);
  if (!response.ok) throw createError({ status: response.status, statusText: response.statusText });
  return response.json();
}
