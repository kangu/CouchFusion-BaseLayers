// Nitro 2 / H3 v1, including Nuxt versions that predate nuxt/server.
import { getRequestWebStream, type H3Event } from "h3";

export {
  createError, createEventStream, defineEventHandler, getCookie, getHeader, getMethod,
  getQuery, getRequestHeader, getRequestIP, readRawBody, setHeaders,
  getRequestProtocol, getRequestURL, getRouterParam, readBody, readMultipartFormData,
  sendRedirect, setCookie, setHeader, setResponseHeader, setResponseHeaders,
  setResponseStatus, type H3Event,
} from "h3";
export { useAppConfig, useRuntimeConfig } from "#imports";

export function setRequestCookieHeader(event: H3Event, value: string) {
  event.node.req.headers.cookie = value;
}

export const getPeerAddress = (event: H3Event) => event.node.req.socket?.remoteAddress;

export function getBodyReader(event: H3Event) {
  const req = event.node.req;
  // H3 v1's Node stream keeps enqueuing after cancel(), throwing on the
  // next chunk or EOF. Stop the iterator without destroying the 413 response.
  if (event.web || event._requestBody || "body" in req || "rawBody" in req ||
      "__unenv__" in req || Symbol.for("h3RawBody") in req || !("iterator" in req) ||
      typeof req.iterator !== "function") {
    return getRequestWebStream(event)?.getReader();
  }
  const chunks: AsyncIterableIterator<Uint8Array> = req.iterator({ destroyOnReturn: false });
  return { read: () => chunks.next(), cancel: async () => { await chunks.return?.(); } };
}

export function fetchInternal<T>(event: H3Event, path: string): Promise<T> {
  return event.$fetch<T>(path);
}
