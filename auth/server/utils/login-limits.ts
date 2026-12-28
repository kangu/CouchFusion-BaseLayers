// Brute-force limits for the login endpoints. Counters are CouchDB documents
// updated with revision-checked retries, so they are shared across server
// processes and survive restarts. Each document expires after its fixed window.
import { createHash } from "node:crypto";
import { createError, setHeader, useRuntimeConfig, type H3Event } from "#database/http";
import {
  deleteDocument,
  getAllDocs,
  getDocumentStrict,
  updateDocumentAtomically,
  type CouchDBDocument,
} from "#database/utils/couchdb";
import { resolveClientAddress } from "#database/utils/client-address";

export interface FailureCounter {
  /** True once `max` failures were recorded for `key` within the current window. */
  blocked(key: string, now?: number): Promise<boolean>;
  /** Records a failure and returns the count within the current window. */
  fail(key: string, now?: number): Promise<number>;
  reset(key: string): Promise<void>;
  /** Clears every counter document in the store (tests). */
  clear(): Promise<void>;
}

interface LoginLimitDocument extends CouchDBDocument {
  kind: string;
  keyHash: string;
  count: number;
  windowStart: number;
  expiresAt: number;
}

const hashKey = (key: string): string =>
  createHash("sha256").update(key).digest("hex");

const documentId = (kind: string, key: string): string =>
  `limit-${kind}-${hashKey(key)}`;

const isActive = (doc: LoginLimitDocument | null, now: number, windowMs: number): boolean => {
  if (!doc) return false;
  const count = Number(doc.count);
  const windowStart = Number(doc.windowStart);
  const expiresAt = Number.isFinite(Number(doc.expiresAt))
    ? Number(doc.expiresAt)
    : windowStart + windowMs;
  return Number.isFinite(count) && count > 0 && Number.isFinite(expiresAt) && now < expiresAt;
};

/** The CouchDB database that stores shared login-limit counters. */
export const loginLimitsDatabaseName = (): string => {
  const config = useRuntimeConfig() as { dbLoginPrefix?: unknown } | undefined;
  const prefix = typeof config?.dbLoginPrefix === "string" ? config.dbLoginPrefix.trim() : "";
  if (!prefix) throw new Error("dbLoginPrefix is required to store login limits");
  return `${prefix}-login-limits`;
};

/** Fixed window per key, starting at its first failure, stored in CouchDB. */
export function createFailureCounter({
  kind,
  max,
  windowMs,
  database = loginLimitsDatabaseName,
}: {
  kind: string;
  max: number;
  windowMs: number;
  database?: () => string;
}): FailureCounter {
  const keyHash = (key: string) => hashKey(key);
  return {
    async blocked(key, now = Date.now()) {
      const db = database();
      const id = documentId(kind, key);
      const doc = await getDocumentStrict<LoginLimitDocument>(db, id);
      if (!doc) return false;
      if (!isActive(doc, now, windowMs)) {
        if (doc._rev) await deleteDocument(db, id, doc._rev).catch(() => null);
        return false;
      }
      return Number(doc.count) >= max;
    },
    async fail(key, now = Date.now()) {
      const db = database();
      const id = documentId(kind, key);
      const hash = keyHash(key);
      const saved = await updateDocumentAtomically<LoginLimitDocument>(
        db,
        id,
        (current) => {
          if (isActive(current, now, windowMs)) {
            const count = Math.max(0, Number(current!.count) || 0) + 1;
            return {
              ...current!,
              _id: id,
              kind,
              keyHash: hash,
              count,
              windowStart: Number(current!.windowStart),
              expiresAt: Number.isFinite(Number(current!.expiresAt))
                ? Number(current!.expiresAt)
                : Number(current!.windowStart) + windowMs,
            };
          }
          return {
            _id: id,
            kind,
            keyHash: hash,
            count: 1,
            windowStart: now,
            expiresAt: now + windowMs,
          };
        },
        { maxAttempts: 10, retryDelayMs: 10 },
      );
      return saved ? Number(saved.count) : 1;
    },
    async reset(key) {
      const db = database();
      const id = documentId(kind, key);
      await updateDocumentAtomically<LoginLimitDocument>(
        db,
        id,
        (current) => {
          if (!current || Number(current.count) <= 0) return null;
          return { ...current, _id: id, count: 0, windowStart: 0, expiresAt: 0 };
        },
        { maxAttempts: 10, retryDelayMs: 10 },
      );
    },
    async clear() {
      const db = database();
      const result = await getAllDocs(db, { include_docs: true });
      for (const row of result?.rows ?? []) {
        const doc = row.doc;
        if (doc?._id && doc._rev) {
          await deleteDocument(db, doc._id, doc._rev).catch(() => null);
        }
      }
    },
  };
}

export const LOGIN_LIMITS = {
  windowMinutes: 15,
  /** Wrong codes for one email before its pending codes are cancelled. */
  codeFailuresPerEmail: 5,
  /** Wrong codes from one address (any email) before it gets 429 for the window. */
  codeFailuresPerAddress: 30,
  /** Wrong passwords for one username before it gets 429 for the window. */
  passwordFailuresPerUser: 5,
  /** Wrong passwords from one address before it gets 429 for the window. */
  passwordFailuresPerAddress: 20,
} as const;

const windowMs = LOGIN_LIMITS.windowMinutes * 60 * 1000;

export const codeFailuresByEmail = createFailureCounter({ kind: "code-email", max: LOGIN_LIMITS.codeFailuresPerEmail, windowMs });
export const codeFailuresByAddress = createFailureCounter({ kind: "code-address", max: LOGIN_LIMITS.codeFailuresPerAddress, windowMs });
export const passwordFailuresByUser = createFailureCounter({ kind: "password-user", max: LOGIN_LIMITS.passwordFailuresPerUser, windowMs });
export const passwordFailuresByAddress = createFailureCounter({ kind: "password-address", max: LOGIN_LIMITS.passwordFailuresPerAddress, windowMs });

/** Clears every login counter in CouchDB (tests). */
export const resetLoginLimits = async (): Promise<void> => {
  await Promise.all(
    [codeFailuresByEmail, codeFailuresByAddress, passwordFailuresByUser, passwordFailuresByAddress]
      .map((counter) => counter.clear()),
  );
};

/** Seconds a caller should wait after a 429 response. */
export const loginLimitRetryAfterSeconds = LOGIN_LIMITS.windowMinutes * 60;

export interface LoginAuditEvent {
  route: "login-with-password" | "login-verify";
  outcome: "invalid-credentials" | "invalid-login" | "rate-limited" | "store-error";
  status: number;
  address?: string;
  subject?: string;
  reason?: string;
  counter?: string;
}

/** Structured security audit line for failed, blocked and error login attempts. */
export const logLoginAudit = (event: LoginAuditEvent): void => {
  const line = {
    time: new Date().toISOString(),
    component: "auth.login",
    ...event,
  };
  console.warn(`[auth:login-audit] ${JSON.stringify(line)}`);
};

/** Logs a failed persistent-counter operation without exposing credentials. */
export const logLoginLimitStoreError = (context: string, error: unknown): void => {
  const message = error instanceof Error ? error.message : "unknown error";
  console.error(`[auth] login limit store error (${context}): ${message}`);
};

/** Logs and throws a 429 with a Retry-After header. */
export const throwLoginRateLimited = (
  event: H3Event,
  audit: Omit<LoginAuditEvent, "outcome" | "status">,
  statusMessage = "Too many attempts. Try again later.",
): never => {
  setHeader(event, "Retry-After", String(loginLimitRetryAfterSeconds));
  logLoginAudit({ ...audit, outcome: "rate-limited", status: 429, reason: audit.reason ?? "limit-exceeded" });
  throw createError({ statusCode: 429, statusMessage });
};

/** Fails closed when the persistent limit store cannot be read or written. */
export const throwLoginStoreUnavailable = (
  audit: Omit<LoginAuditEvent, "outcome" | "status">,
  context: string,
  error: unknown,
): never => {
  logLoginLimitStoreError(context, error);
  logLoginAudit({ ...audit, outcome: "store-error", status: 503, reason: "limit-store-unavailable" });
  throw createError({ statusCode: 503, statusMessage: "Login temporarily unavailable" });
};

/**
 * The client's address for the per-address limits. `X-Real-IP` is used only
 * when the immediate socket peer is in `authTrustedProxies` (loopback and
 * private proxy ranges by default; `none` ignores the header). A client
 * reaching the app without a trusted proxy cannot fake the header.
 */
export const clientAddress = (event: H3Event): string => {
  const config = useRuntimeConfig() as { authTrustedProxies?: unknown } | undefined;
  return resolveClientAddress(event, { trustedProxies: config?.authTrustedProxies }).address;
};
