// The layer test suite runs against H3 v1. Keep the Node fixtures out of
// the server directories that Nuxt scans for application handlers.
import { createApp, createEvent, toNodeListener, type EventHandler } from "h3";
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";

export function testRequest(options: {
  headers?: Record<string, string>;
  peer?: string | null;
  method?: string;
  url?: string;
  body?: string;
} = {}) {
  const socket = new Socket();
  if (options.peer) Object.defineProperty(socket, "remoteAddress", { value: options.peer });
  const req = new IncomingMessage(socket);
  req.headers = options.headers ?? {};
  req.method = options.method ?? "GET";
  req.url = options.url ?? "/";
  if (options.body !== undefined) Object.assign(req, { body: options.body });
  const res = new ServerResponse(req);
  res.on("finish", () => socket.destroy());
  res.on("close", () => socket.destroy());
  return { event: createEvent(req, res), req, socket };
}

export async function listenTestHandler(handler: EventHandler) {
  const app = createApp();
  app.use(handler);
  const server = createServer(toNodeListener(app));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return { server, url: `http://127.0.0.1:${port}` };
}
