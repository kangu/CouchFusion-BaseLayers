import { createEvent } from "h3";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, expect, it } from "vitest";
import {
  parseMultipartFormData,
  readBoundedMultipartFormData,
} from "./http-multipart";

const BOUNDARY = "----mindarchy-test-boundary";

const buildMultipart = (parts: Array<{ headers: string; data: Buffer | string }>, boundary = BOUNDARY) => {
  const chunks: Buffer[] = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n${part.headers}\r\n\r\n`, "utf8"));
    chunks.push(Buffer.isBuffer(part.data) ? part.data : Buffer.from(part.data, "utf8"));
    chunks.push(Buffer.from("\r\n", "utf8"));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return Buffer.concat(chunks);
};

const createMockEvent = (options: {
  method?: string;
  body?: Buffer;
  headers?: Record<string, string>;
}) => {
  const method = options.method ?? "POST";
  const headers = Object.fromEntries(
    Object.entries(options.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const socket = new Socket();
  const req = new IncomingMessage(socket);
  req.method = method;
  req.url = "/api/content/local-images";
  req.headers = headers;
  if (options.body !== undefined) {
    req.body = options.body;
  }
  const res = new ServerResponse(req);
  res.on("finish", () => socket.destroy());
  res.on("close", () => socket.destroy());
  const event = createEvent(req, res);
  event.context = {};
  return event;
};

describe("parseMultipartFormData", () => {
  it("parses file and text parts with binary data preserved", () => {
    const binary = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x0d, 0x0a]);
    const body = buildMultipart([
      {
        headers: 'Content-Disposition: form-data; name="title"',
        data: "hello",
      },
      {
        headers:
          'Content-Disposition: form-data; name="file"; filename="photo.png"\r\nContent-Type: image/png',
        data: binary,
      },
    ]);

    const parts = parseMultipartFormData(body, BOUNDARY);

    expect(parts).toHaveLength(2);
    expect(parts[0]).toMatchObject({ name: "title", data: Buffer.from("hello") });
    expect(parts[0]?.filename).toBeUndefined();
    expect(parts[1]).toMatchObject({
      name: "file",
      filename: "photo.png",
      type: "image/png",
    });
    expect(parts[1]?.data.equals(binary)).toBe(true);
  });

  it("supports quoted boundary parameters", async () => {
    const body = buildMultipart(
      [{ headers: 'Content-Disposition: form-data; name="file"; filename="a.png"', data: "x" }],
      "quoted boundary",
    );
    const event = createMockEvent({
      body,
      headers: {
        "content-type": 'multipart/form-data; boundary="quoted boundary"',
      },
    });

    const parts = await readBoundedMultipartFormData(event, 1024, () => new Error("too large"));

    expect(parts).toHaveLength(1);
    expect(parts[0]?.filename).toBe("a.png");
  });

  it("rejects malformed bodies with a 400 error", () => {
    expect(() => parseMultipartFormData(Buffer.from("not multipart"), BOUNDARY)).toThrowError(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});

describe("readBoundedMultipartFormData", () => {
  it("returns an empty list for an empty body", async () => {
    const event = createMockEvent({
      body: Buffer.alloc(0),
      headers: { "content-type": `multipart/form-data; boundary=${BOUNDARY}` },
    });

    await expect(
      readBoundedMultipartFormData(event, 1024, () => new Error("too large")),
    ).resolves.toEqual([]);
  });

  it("rejects non-multipart requests", async () => {
    const event = createMockEvent({
      body: Buffer.from("{}"),
      headers: { "content-type": "application/json" },
    });

    await expect(
      readBoundedMultipartFormData(event, 1024, () => new Error("too large")),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects declared Content-Length over the limit before reading", async () => {
    const event = createMockEvent({
      headers: {
        "content-type": `multipart/form-data; boundary=${BOUNDARY}`,
        "content-length": "2048",
      },
    });

    await expect(
      readBoundedMultipartFormData(event, 1024, () => new Error("too large")),
    ).rejects.toThrow("too large");
  });

  it("rejects streams that exceed the limit without a Content-Length header", async () => {
    const body = buildMultipart([
      { headers: 'Content-Disposition: form-data; name="file"; filename="a.png"', data: "x".repeat(500) },
    ]);
    const event = createMockEvent({
      body,
      headers: { "content-type": `multipart/form-data; boundary=${BOUNDARY}` },
    });

    await expect(
      readBoundedMultipartFormData(event, 200, () => new Error("too large")),
    ).rejects.toThrow("too large");
  });
});
