import { createError, getRequestHeader, type H3Event } from "#database/http";
import { readBoundedBody } from "./http-body";

export type MultipartFormPart = {
  name?: string;
  filename?: string;
  type?: string;
  data: Buffer;
};

const invalidMultipart = () =>
  createError({
    statusCode: 400,
    statusMessage: "Invalid multipart form data",
  });

const getBoundary = (contentType: string | undefined): string | null => {
  if (!contentType || !/^multipart\/form-data\b/i.test(contentType)) return null;
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = match?.[1] ?? match?.[2];
  return boundary ? boundary : null;
};

const parsePartHeaders = (rawHeaders: Buffer) => {
  const headers = new Map<string, string>();
  for (const line of rawHeaders.toString("utf8").split("\r\n")) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return headers;
};

const getDispositionParam = (disposition: string, param: string): string | undefined => {
  const match = disposition.match(new RegExp(`(?:^|;)\\s*${param}="([^"]*)"`, "i"));
  return match?.[1];
};

/**
 * Parses a `multipart/form-data` body that has already been read into a bounded
 * buffer. Mirrors the part shape of H3's `readMultipartFormData` while keeping
 * parsing independent of the installed H3 version.
 */
export const parseMultipartFormData = (
  body: Buffer,
  boundary: string,
): MultipartFormPart[] => {
  if (!boundary) throw invalidMultipart();

  const delimiter = Buffer.from(`--${boundary}`, "latin1");
  const nextSeparator = Buffer.from(`\r\n--${boundary}`, "latin1");
  const emptyLine = Buffer.from("\r\n\r\n", "latin1");
  const parts: MultipartFormPart[] = [];

  let index = body.indexOf(delimiter);
  if (index === -1) throw invalidMultipart();

  for (;;) {
    let cursor = index + delimiter.length;
    if (body[cursor] === 0x2d && body[cursor + 1] === 0x2d) break;

    if (body[cursor] === 0x0d && body[cursor + 1] === 0x0a) {
      cursor += 2;
    } else if (body[cursor] === 0x0a) {
      cursor += 1;
    } else {
      throw invalidMultipart();
    }

    const headerEnd = body.indexOf(emptyLine, cursor);
    if (headerEnd === -1) throw invalidMultipart();

    const headers = parsePartHeaders(body.subarray(cursor, headerEnd));
    const contentStart = headerEnd + emptyLine.length;
    const separatorIndex = body.indexOf(nextSeparator, contentStart);
    if (separatorIndex === -1) throw invalidMultipart();

    const disposition = headers.get("content-disposition") ?? "";
    const part: MultipartFormPart = {
      data: body.subarray(contentStart, separatorIndex),
    };
    const name = getDispositionParam(disposition, "name");
    const filename = getDispositionParam(disposition, "filename");
    const type = headers.get("content-type");
    if (name !== undefined) part.name = name;
    if (filename !== undefined) part.filename = filename;
    if (type !== undefined) part.type = type;
    parts.push(part);

    index = separatorIndex + 2;
  }

  return parts;
};

/**
 * Reads and parses a multipart request body while enforcing `maxBytes` from the
 * Content-Length header and while streaming, before buffering beyond the limit.
 */
export async function readBoundedMultipartFormData(
  event: H3Event,
  maxBytes: number,
  tooLarge: () => Error,
): Promise<MultipartFormPart[]> {
  const contentType = getRequestHeader(event, "content-type");
  const boundary = getBoundary(contentType);
  if (!boundary) throw invalidMultipart();

  const body = await readBoundedBody(event, maxBytes, tooLarge);
  if (!body.length) return [];
  return parseMultipartFormData(body, boundary);
}
