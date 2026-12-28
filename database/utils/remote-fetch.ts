/**
 * Safe transport for admin-configured datasync servers.
 *
 * Uses Node's http/https modules instead of global fetch so that every remote
 * connection is:
 *  - checked against the configured host allowlist and the http/Tailscale rule;
 *  - resolved once and checked against private, loopback, link-local, CGNAT and
 *    metadata address ranges (IPv4 and IPv6), then pinned to that resolved IP
 *    to prevent DNS rebinding between validation and connection;
 *  - never allowed to follow redirects automatically;
 *  - bounded in time and in response size.
 *
 * Local CouchDB calls (runtimeConfig.couchUrl) stay on the trusted local path
 * and do not go through this module.
 */
import { request as httpRequest, type IncomingMessage, type RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isRemoteHostAllowed, isTailscaleHost } from "./remote-host";

export type RemoteFetchErrorCode =
    | "invalid-url"
    | "host-not-allowed"
    | "blocked-address"
    | "dns"
    | "timeout"
    | "aborted"
    | "too-large"
    | "redirect"
    | "network";

export interface RemoteFetchErrorOptions {
    cause?: unknown;
    status?: number;
    name?: string;
}

export class RemoteFetchError extends Error {
    readonly code: RemoteFetchErrorCode;
    readonly status?: number;

    constructor(code: RemoteFetchErrorCode, message: string, options: RemoteFetchErrorOptions = {}) {
        super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
        this.name = options.name ?? "RemoteFetchError";
        this.code = code;
        if (options.status !== undefined) {
            this.status = options.status;
        }
    }
}

export interface ResolvedAddress {
    address: string;
    family: number;
}

/** Test seam; production always uses DNS plus the built-in address policy. */
export interface RemoteFetchDependencies {
    resolve?: (hostname: string) => Promise<ResolvedAddress[]>;
    isAddressAllowed?: (address: string) => boolean;
}

export interface RemoteFetchInit {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Uint8Array;
    signal?: AbortSignal;
    timeoutMs?: number;
    maxBytes?: number;
    allowedHosts: unknown;
    /** @internal */
    deps?: RemoteFetchDependencies;
}

export const DEFAULT_REMOTE_TIMEOUT_MS = 15_000;
export const DEFAULT_REMOTE_MAX_BYTES = 10 * 1024 * 1024;

/** Safe fields for server-side logs; never includes URLs, credentials or bodies. */
export const remoteErrorLogFields = (error: unknown) => {
    const value = error as {
        name?: unknown;
        code?: unknown;
        status?: unknown;
        cause?: { name?: unknown; code?: unknown };
    } | null;
    return {
        name: typeof value?.name === "string" ? value.name : undefined,
        code: typeof value?.code === "string" ? value.code : undefined,
        status: typeof value?.status === "number" ? value.status : undefined,
        causeName: typeof value?.cause?.name === "string" ? value.cause.name : undefined,
        causeCode: typeof value?.cause?.code === "string" ? value.cause.code : undefined,
    };
};

const parseIPv4 = (address: string): number[] | null => {
    if (isIP(address) !== 4) {
        return null;
    }
    const parts = address.split(".").map(Number);
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
        return null;
    }
    return parts;
};

const parseIPv6 = (address: string): number[] | null => {
    let value = address.toLowerCase();
    if (value.includes("%") || isIP(address) !== 6) {
        return null;
    }

    // Convert an embedded IPv4 tail (e.g. ::ffff:127.0.0.1) into two hextets.
    if (value.includes(".")) {
        const lastColon = value.lastIndexOf(":");
        if (lastColon < 0) {
            return null;
        }
        const ipv4 = parseIPv4(value.slice(lastColon + 1));
        if (!ipv4) {
            return null;
        }
        const high = ((ipv4[0]! << 8) | ipv4[1]!).toString(16);
        const low = ((ipv4[2]! << 8) | ipv4[3]!).toString(16);
        value = `${value.slice(0, lastColon)}:${high}:${low}`;
    }

    const halves = value.split("::");
    if (halves.length > 2) {
        return null;
    }
    const parseGroups = (part: string): number[] | null => {
        if (!part) {
            return [];
        }
        const groups = part.split(":");
        const result: number[] = [];
        for (const group of groups) {
            if (!/^[0-9a-f]{1,4}$/.test(group)) {
                return null;
            }
            result.push(parseInt(group, 16));
        }
        return result;
    };
    const head = parseGroups(halves[0]!);
    if (!head) {
        return null;
    }
    let groups = head;
    if (halves.length === 2) {
        const tail = parseGroups(halves[1]!);
        if (!tail) {
            return null;
        }
        const missing = 8 - head.length - tail.length;
        if (missing < 1) {
            return null;
        }
        groups = [...head, ...new Array<number>(missing).fill(0), ...tail];
    }
    if (groups.length !== 8) {
        return null;
    }
    const bytes: number[] = [];
    for (const group of groups) {
        bytes.push((group >> 8) & 0xff, group & 0xff);
    }
    return bytes;
};

const isBlockedIPv4 = (octets: number[]): boolean => {
    const [a, b, c] = octets as [number, number, number, number];
    if (a === 0) return true; // "this network" 0.0.0.0/8
    if (a === 10) return true; // private 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / Tailscale range 100.64.0.0/10
    if (a === 127) return true; // loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // link-local and cloud metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // private 172.16.0.0/12
    if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments 192.0.0.0/24
    if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
    if (a === 192 && b === 88 && c === 99) return true; // 6to4 relay anycast
    if (a === 192 && b === 168) return true; // private 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking 198.18.0.0/15
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // multicast, reserved and broadcast (224.0.0.0-255.255.255.255)
    return false;
};

const isBlockedIPv6 = (bytes: number[]): boolean => {
    const allZeroUntil = (end: number) => bytes.slice(0, end).every((byte) => byte === 0);
    const allZero = bytes.every((byte) => byte === 0);
    if (allZero) return true; // ::
    if (allZeroUntil(15) && bytes[15] === 1) return true; // ::1 loopback

    const b0 = bytes[0]!;
    const b1 = bytes[1]!;
    if ((b0 & 0xfe) === 0xfc) return true; // unique-local fc00::/7
    if (b0 === 0xfe && (b1 & 0xc0) === 0x80) return true; // link-local fe80::/10
    if (b0 === 0xff) return true; // multicast ff00::/8

    // IPv4-mapped (::ffff:0:0/96), IPv4-compatible (::/96) and NAT64 (64:ff9b::/96):
    // never needed for an allowlisted sync server, so reject the whole range.
    if (allZeroUntil(10) && bytes[10] === 0xff && bytes[11] === 0xff) return true;
    if (allZeroUntil(12)) return true;
    if (b0 === 0x00 && b1 === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b) return true;

    // 6to4 (2002::/16), Teredo (2001::/32), ORCHID (2001:10::/28),
    // documentation (2001:db8::/32, 3fff::/20), discard (100::/64), benchmarking.
    if (b0 === 0x20 && b1 === 0x02) return true;
    if (b0 === 0x20 && b1 === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) return true;
    if (b0 === 0x20 && b1 === 0x01 && (bytes[2]! & 0xf0) === 0x00 && bytes[3] === 0x10) return true;
    if (b0 === 0x20 && b1 === 0x01 && bytes[2] === 0x0d && bytes[3] === 0xb8) return true;
    if (b0 === 0x3f && b1 === 0xff && (bytes[2]! & 0xf0) === 0x00) return true;
    if (b0 === 0x01 && b1 === 0x00 && bytes.slice(2, 8).every((byte) => byte === 0)) return true;

    return false;
};

/** True when an IP literal must not be contacted by a datasync remote request. */
export const isBlockedAddress = (address: string): boolean => {
    const trimmed = address.trim();
    const version = isIP(trimmed);
    if (version === 4) {
        const octets = parseIPv4(trimmed);
        return !octets || isBlockedIPv4(octets);
    }
    if (version === 6) {
        const bytes = parseIPv6(trimmed);
        return !bytes || isBlockedIPv6(bytes);
    }
    // Hostnames are resolved before this check; anything else fails closed.
    return true;
};

const defaultResolve = async (hostname: string): Promise<ResolvedAddress[]> => {
    const results = await dnsLookup(hostname, { all: true, verbatim: true });
    return results.map((entry) => ({ address: entry.address, family: entry.family }));
};

const stripBrackets = (hostname: string): string =>
    hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;

const wrapNetworkError = (error: unknown): RemoteFetchError => {
    if (error instanceof RemoteFetchError) {
        return error;
    }
    const name = (error as { name?: string })?.name;
    return new RemoteFetchError("network", "The remote request failed.", {
        cause: error,
        ...(name === "AbortError" || name === "TimeoutError" ? { name } : {}),
    });
};

interface ValidatedDestination {
    url: URL;
    address: ResolvedAddress;
}

const validateDestination = async (
    rawUrl: string,
    allowedHosts: unknown,
    deps: RemoteFetchDependencies | undefined,
): Promise<ValidatedDestination> => {
    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        throw new RemoteFetchError("invalid-url", "The remote address is not valid.");
    }
    if (url.username || url.password) {
        throw new RemoteFetchError("invalid-url", "Credentials must not be embedded in the remote address.");
    }
    if (url.protocol !== "https:" && !(url.protocol === "http:" && isTailscaleHost(url.hostname))) {
        throw new RemoteFetchError("invalid-url", "The remote address must use https://.");
    }
    if (!isRemoteHostAllowed(url.origin, allowedHosts)) {
        throw new RemoteFetchError("host-not-allowed", "The remote host is not in the configured datasync allowlist.");
    }

    const hostname = stripBrackets(url.hostname);
    const literal = isIP(hostname);
    let addresses: ResolvedAddress[];
    if (literal) {
        addresses = [{ address: hostname, family: literal }];
    } else {
        const resolve = deps?.resolve ?? defaultResolve;
        try {
            addresses = await resolve(hostname);
        } catch (error) {
            if (error instanceof RemoteFetchError) {
                throw error;
            }
            throw new RemoteFetchError("dns", "The remote host name could not be resolved.", { cause: error });
        }
    }
    if (!addresses.length) {
        throw new RemoteFetchError("dns", "The remote host name could not be resolved.");
    }

    const addressAllowed = deps?.isAddressAllowed ?? ((address: string) => !isBlockedAddress(address));
    for (const entry of addresses) {
        if (!addressAllowed(entry.address)) {
            throw new RemoteFetchError("blocked-address", "The remote address is not permitted.");
        }
    }

    return { url, address: addresses[0]! };
};

/**
 * Resolves and validates a remote host without making an HTTP request. Used by
 * the replication job route because CouchDB itself performs that replication.
 */
export const validateRemoteDestination = async (
    rawUrl: string,
    allowedHosts: unknown,
    deps?: RemoteFetchDependencies,
): Promise<void> => {
    await validateDestination(rawUrl, allowedHosts, deps);
};

/**
 * Validated remote request. Returns a buffered Response (body already bounded
 * by maxBytes). Redirects are rejected rather than followed.
 */
export const remoteFetch = async (rawUrl: string, init: RemoteFetchInit): Promise<Response> => {
    const { url, address } = await validateDestination(rawUrl, init.allowedHosts, init.deps);

    const timeoutMs = init.timeoutMs ?? DEFAULT_REMOTE_TIMEOUT_MS;
    const maxBytes = init.maxBytes ?? DEFAULT_REMOTE_MAX_BYTES;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
        throw new RemoteFetchError("invalid-url", "Invalid request timeout.");
    }
    if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
        throw new RemoteFetchError("invalid-url", "Invalid response size limit.");
    }

    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(init.headers ?? {})) {
        if (typeof value === "string") {
            headers[key] = value;
        }
    }
    if (!Object.keys(headers).some((key) => key.toLowerCase() === "accept-encoding")) {
        headers["accept-encoding"] = "identity";
    }

    const hostname = stripBrackets(url.hostname);
    const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
    const requestOptions: RequestOptions & { servername?: string; rejectUnauthorized?: boolean } = {
        protocol: url.protocol,
        hostname,
        port,
        path: `${url.pathname}${url.search}`,
        method: init.method ?? "GET",
        headers,
        agent: false,
        lookup: ((_host: string, options: unknown, callback: (...args: unknown[]) => void) => {
            const opts = typeof options === "function" ? {} : (options as { all?: boolean } | undefined);
            const cb = (typeof options === "function" ? options : callback) as (...args: unknown[]) => void;
            if (opts?.all) {
                cb(null, [{ address: address.address, family: address.family }]);
            } else {
                cb(null, address.address, address.family);
            }
        }) as RequestOptions["lookup"],
        ...(isIP(hostname) ? {} : { servername: hostname }),
        rejectUnauthorized: true,
    };

    const requestFn = url.protocol === "https:" ? httpsRequest : httpRequest;

    return new Promise<Response>((resolve, reject) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const abortSignal = init.signal;

        const cleanup = () => {
            if (timer) clearTimeout(timer);
            abortSignal?.removeEventListener("abort", onAbort);
        };

        const finishError = (error: unknown) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (requestStarted) {
                request.destroy();
            }
            reject(error);
        };

        const onAbort = () => {
            const reason = abortSignal?.reason;
            const timedOut = Boolean(reason && (reason as { name?: string }).name === "TimeoutError");
            finishError(
                new RemoteFetchError(timedOut ? "timeout" : "aborted", timedOut ? "No answer before the time limit." : "The request was cancelled.", {
                    name: timedOut ? "TimeoutError" : "AbortError",
                    cause: reason,
                }),
            );
        };

        let requestStarted = false;
        const request = requestFn(requestOptions, (response: IncomingMessage) => {
            if (settled) {
                response.resume();
                return;
            }
            const status = response.statusCode ?? 502;
            if (status >= 300 && status < 400) {
                response.resume();
                finishError(new RemoteFetchError("redirect", `The remote server answered with a redirect (HTTP ${status}).`, { status }));
                return;
            }

            const chunks: Buffer[] = [];
            let total = 0;
            response.on("data", (chunk: Buffer | string) => {
                if (settled) return;
                const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                total += buffer.length;
                if (total > maxBytes) {
                    finishError(new RemoteFetchError("too-large", "The remote response exceeded the size limit.", { status }));
                    response.destroy();
                    return;
                }
                chunks.push(buffer);
            });
            response.on("error", (error) => finishError(wrapNetworkError(error)));
            response.on("aborted", () => finishError(new RemoteFetchError("network", "The remote response was interrupted.")));
            response.on("end", () => {
                if (settled) return;
                settled = true;
                cleanup();
                const body = Buffer.concat(chunks);
                const responseHeaders = new Headers();
                for (let index = 0; index < response.rawHeaders.length; index += 2) {
                    const name = response.rawHeaders[index];
                    const value = response.rawHeaders[index + 1];
                    if (name && value !== undefined) {
                        try {
                            responseHeaders.append(name, value);
                        } catch {
                            // Ignore malformed upstream header names/values.
                        }
                    }
                }
                const noBody = status === 204 || status === 304 || status === 205;
                try {
                    resolve(
                        new Response(noBody ? null : body, {
                            status,
                            statusText: response.statusMessage ?? "",
                            headers: responseHeaders,
                        }),
                    );
                } catch (error) {
                    reject(new RemoteFetchError("network", "The remote response could not be read.", { cause: error }));
                }
            });
        });

        requestStarted = true;
        request.on("error", (error) => {
            if (settled) return;
            finishError(wrapNetworkError(error));
        });
        if (abortSignal) {
            if (abortSignal.aborted) {
                onAbort();
                return;
            }
            abortSignal.addEventListener("abort", onAbort, { once: true });
        }
        timer = setTimeout(() => {
            finishError(new RemoteFetchError("timeout", "No answer before the time limit.", { name: "TimeoutError" }));
        }, timeoutMs);

        if (init.body !== undefined) {
            request.write(init.body);
        }
        request.end();
    });
};
