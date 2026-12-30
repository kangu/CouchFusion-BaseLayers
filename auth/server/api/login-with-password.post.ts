import { createError, defineEventHandler, readBody, setHeader, useRuntimeConfig } from "#database/http"
import { getDocument, authenticate, type CouchDBUserDocument } from '#database/utils/couchdb';
import { isEditorOutsideSite } from '#database/utils/site-user';
import { issueSessionCookie } from '../utils/session-cookie';
import {
    clientAddress,
    logLoginAudit,
    logLoginLimitStoreError,
    passwordFailuresByAddress,
    passwordFailuresByUser,
    throwLoginRateLimited,
    throwLoginStoreUnavailable,
} from '../utils/login-limits';

// Helper function so not to import anything external
function isValidEmail (email: unknown) {
    // simple RFC 5322-ish check — good enough for most APIs
    return typeof email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
}

export default defineEventHandler(async (event) => {
    const body = await readBody<{ username?: string; password?: string }>(event)

    if (!body || typeof body.username !== 'string') {
        throw createError({
            statusCode: 400,
            statusMessage: 'Invalid input: "username" must be a string',
        })
    }

    if (!body || typeof body.password !== 'string') {
        throw createError({
            statusCode: 400,
            statusMessage: 'Invalid input: "passowrd" must be a string',
        })
    }

    const config = useRuntimeConfig()
    const dbLoginPrefix = config.dbLoginPrefix || ""

    // Try with prefix first, then without prefix
    const username = body.username.trim()
    const fullUsername = `${dbLoginPrefix}${username}`

    // Brute-force limits, checked before CouchDB's (deliberately slow) password check.
    // The username is counted without the app prefix, so both spellings share a counter.
    const address = clientAddress(event)
    const lowered = username.toLowerCase()
    const userKey = dbLoginPrefix && lowered.startsWith(dbLoginPrefix.toLowerCase())
        ? lowered.slice(dbLoginPrefix.length)
        : lowered
    const auditBase = { route: 'login-with-password' as const, address, subject: userKey };
    let blocked = false;
    try {
        blocked = await passwordFailuresByAddress.blocked(address);
        if (!blocked) blocked = await passwordFailuresByUser.blocked(userKey);
    } catch (error) {
        throwLoginStoreUnavailable(auditBase, 'password-blocked-check', error);
    }
    if (blocked) {
        throwLoginRateLimited(event, auditBase);
    }

    let result = await authenticate(fullUsername, body.password).catch(() => null)
    
    if (!result?.ok && username !== fullUsername) {
        result = await authenticate(username, body.password).catch(() => null)
    }

    // The unprefixed fallback is also used by server administrators, who
    // may have no _users document. Do not issue a different site's editor cookie.
    const userDoc = result?.ok && result.name
        ? await getDocument<CouchDBUserDocument>('_users', `org.couchdb.user:${result.name}`).catch(() => null)
        : null
    const roles = [...(result?.roles ?? []), ...(Array.isArray(userDoc?.roles) ? userDoc.roles : [])]
    if (!result?.ok || isEditorOutsideSite(result.name, roles, dbLoginPrefix)) {
        try {
            await passwordFailuresByAddress.fail(address)
            await passwordFailuresByUser.fail(userKey)
        } catch (error) {
            throwLoginStoreUnavailable(auditBase, 'password-failure-record', error);
        }
        logLoginAudit({ ...auditBase, outcome: 'invalid-credentials', status: 401, reason: 'invalid-credentials' });
        throw createError({
            statusCode: 401,
            statusMessage: 'Invalid username or password',
        })
    }
    try {
        await passwordFailuresByUser.reset(userKey)
    } catch (error) {
        logLoginLimitStoreError('password-success-reset', error);
    }

    // CouchDB's own cookie lasts only its 600 s timeout; issue the layer's long-lived one.
    // A server admin may have no _users document; the helper then uses the admin salt.
    const issued = await issueSessionCookie(event, userDoc ?? (result.name ? { name: result.name } : null), config)
    if (!issued && config.authHostCookie) {
        throw createError({ statusCode: 503, statusMessage: 'Session unavailable' })
    }
    if (!issued && result.setCookie) {
        console.warn('[auth] no CouchDB cookie secret available; falling back to the short CouchDB session')
        setHeader(event, 'Set-Cookie', result.setCookie)
    }

    return {success: result.ok}
})
