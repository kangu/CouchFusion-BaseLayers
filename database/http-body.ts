import { getRequestHeader, getBodyReader, type H3Event } from "#database/http";

// Enforce the limit on the actual stream, even without a Content-Length.
// Preserve raw bytes for callers such as payment webhooks.
export async function readBoundedBody(
  event: H3Event,
  maxBytes: number,
  tooLarge: () => Error,
): Promise<Buffer> {
  const declared = Number(getRequestHeader(event, "content-length"));
  if (declared > maxBytes) throw tooLarge();
  const reader = getBodyReader(event);
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk: Uint8Array = typeof value === "string" ? Buffer.from(value) : value;
    size += chunk.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}
