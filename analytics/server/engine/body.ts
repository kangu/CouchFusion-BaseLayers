/**
 * Size-limited request body reading. Unlike h3's `readBody`, this stops
 * reading (413) as soon as the limit is passed, so a huge or endless body
 * can't fill memory.
 */
import { readBoundedBody } from "#database/http-body";
import { createError, type H3Event } from "#database/http";

/** Public hit ingestion (`/api/stats`). Real hits are well under 4 KB. */
export const STATS_BODY_LIMIT = 32 * 1024;
/** Default for admin, share and v1 API routes. */
export const API_BODY_LIMIT = 64 * 1024;

const tooLarge = (maxBytes: number) =>
  createError({ statusCode: 413, statusMessage: `Request body too large (max ${Math.round(maxBytes / 1024)} KB)` });

/** Reads the raw body as UTF-8 text, or null when there is none. */
export const readLimitedText = async (event: H3Event, maxBytes: number): Promise<string | null> => {
  const body = await readBoundedBody(event, maxBytes, () => tooLarge(maxBytes));
  return body.length ? body.toString("utf8") : null;
};

/** Reads and parses a JSON body; returns the raw text when it isn't valid JSON. */
export const readLimitedBody = async (event: H3Event, maxBytes: number): Promise<unknown> => {
  const text = await readLimitedText(event, maxBytes);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
