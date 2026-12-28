/**
 * Safe URL helpers for CMS-provided link props. Kept dependency-free and
 * browser-safe so the write validator, renderer and app link sinks all apply
 * the same rules.
 *
 * Allowed: absolute http(s) URLs, mailto: links, root-relative paths and
 * same-document fragments. Rejected: protocol-relative URLs, backslashes and
 * all other schemes (javascript:, data:, vbscript:, file:, ...).
 */

const CONTROL_OR_WHITESPACE = /[\u0000-\u0020\u007f]/;

const URL_PROP_NAMES = new Set([
    "href",
    "url",
    "uri",
    "src",
    "action",
    "formaction",
    "poster",
    "cite",
    "guide",
    "repo",
    "issues",
    "shareurl",
    "to",
]);

export const isHrefPropKey = (key: string): boolean => {
    const normalized = key
        .trim()
        .replace(/^v-bind:/i, "")
        .replace(/^:/, "")
        .toLowerCase();
    if (!normalized || normalized === "link") {
        return false;
    }
    return URL_PROP_NAMES.has(normalized) || /(?:url|href|uri)$/.test(normalized);
};

const parseJsonString = (value: string): { ok: true; value: unknown } | { ok: false } => {
    const trimmed = value.trim();
    if (!trimmed) {
        return { ok: false };
    }
    try {
        return { ok: true, value: JSON.parse(trimmed) };
    } catch {
        return { ok: false };
    }
};

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
};

/**
 * Returns the trimmed, allowed URL or null. Empty strings and non-strings are
 * rejected so callers decide whether an absent value is allowed.
 */
export const safeHref = (value: unknown): string | null => {
    if (typeof value !== "string") {
        return null;
    }
    const trimmed = value.trim();
    if (!trimmed || CONTROL_OR_WHITESPACE.test(trimmed) || trimmed.includes("\\")) {
        return null;
    }

    // Root-relative path, but never protocol-relative `//host` or `///`.
    if (trimmed.startsWith("/")) {
        return trimmed.startsWith("//") ? null : trimmed;
    }

    // Same-document fragment used by in-page navigation.
    if (trimmed.startsWith("#")) {
        return trimmed.length > 1 ? trimmed : null;
    }

    const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed);
    if (!schemeMatch) {
        // Bare relative paths such as "page" are not allowed.
        return null;
    }
    const scheme = schemeMatch[1]!.toLowerCase();
    if (scheme === "mailto") {
        const address = trimmed.slice(schemeMatch[0].length);
        return address ? trimmed : null;
    }
    if (scheme !== "http" && scheme !== "https") {
        return null;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
        return null;
    }
    try {
        const parsed = new URL(trimmed);
        if (!parsed.hostname) {
            return null;
        }
        return trimmed;
    } catch {
        return null;
    }
};

export interface UnsafeHrefIssue {
    path: string;
    value: unknown;
}

const joinPath = (base: string, key: string | number): string => {
    if (typeof key === "number") {
        return `${base}[${key}]`;
    }
    if (!base) {
        return key;
    }
    return /^[A-Za-z_$][\w$]*$/.test(key)
        ? `${base}.${key}`
        : `${base}[${JSON.stringify(key)}]`;
};

const collectUnsafeHrefs = (
    value: unknown,
    keyHint: string | null,
    path: string,
    issues: UnsafeHrefIssue[],
): void => {
    if (keyHint && keyHint.includes(":")) {
        const colonPrefixed = /^(?::|v-bind:)/i.test(keyHint);
        const targetKey = keyHint.replace(/^(?::|v-bind:)/i, "");
        if (colonPrefixed && typeof value === "string") {
            const parsed = parseJsonString(value);
            if (parsed.ok) {
                collectUnsafeHrefs(parsed.value, targetKey, path, issues);
                return;
            }
            if (isHrefPropKey(targetKey)) {
                issues.push({ path, value });
            }
            return;
        }
    }

    if (keyHint && (keyHint === "__contentI18n" || /^:__contentI18n$/i.test(keyHint))) {
        if (typeof value === "string") {
            const parsed = parseJsonString(value);
            if (parsed.ok) {
                collectUnsafeHrefs(parsed.value, null, path, issues);
            }
            return;
        }
    }

    if (keyHint && isHrefPropKey(keyHint)) {
        if (value === undefined || value === null) {
            return;
        }
        if (typeof value === "string") {
            if (value.trim() === "") {
                return;
            }
            if (safeHref(value) === null) {
                issues.push({ path, value });
            }
            return;
        }
        // Some generic prop names (e.g. `action`) can hold a structured
        // value with a nested href. Inspect that shape instead of rejecting it.
        if (Array.isArray(value) || isPlainObject(value)) {
            collectUnsafeHrefs(value, null, path, issues);
            return;
        }
        issues.push({ path, value });
        return;
    }

    if (typeof value === "string") {
        if (keyHint && /^(?::|v-bind:)/i.test(keyHint)) {
            const parsed = parseJsonString(value);
            if (parsed.ok) {
                const targetKey = keyHint.replace(/^(?::|v-bind:)/i, "");
                collectUnsafeHrefs(parsed.value, targetKey, path, issues);
            }
        }
        return;
    }

    if (Array.isArray(value)) {
        value.forEach((entry, index) => {
            collectUnsafeHrefs(entry, null, joinPath(path, index), issues);
        });
        return;
    }

    if (isPlainObject(value)) {
        for (const [key, entry] of Object.entries(value)) {
            collectUnsafeHrefs(entry, key, joinPath(path, key), issues);
        }
    }
};

/** Finds URL-bearing props anywhere in a stored body or prop tree. */
export const findUnsafeHrefs = (value: unknown): UnsafeHrefIssue[] => {
    const issues: UnsafeHrefIssue[] = [];
    collectUnsafeHrefs(value, null, "", issues);
    return issues;
};

/** Recursively drops or trims unsafe URL-bearing props for rendering. */
export const sanitizeHrefProps = <T extends Record<string, unknown>>(
    props: T,
): T => {
    const sanitize = (value: unknown): unknown => {
        if (Array.isArray(value)) {
            return value.map(sanitize);
        }
        if (!isPlainObject(value)) {
            return value;
        }
        const result: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(value)) {
            if (isHrefPropKey(key)) {
                if (typeof entry === "string") {
                    const safe = safeHref(entry);
                    if (safe !== null) {
                        result[key] = safe;
                    }
                    continue;
                }
                if (Array.isArray(entry) || isPlainObject(entry)) {
                    result[key] = sanitize(entry);
                }
                continue;
            }
            result[key] = sanitize(entry);
        }
        return result;
    };

    return sanitize(props) as T;
};
