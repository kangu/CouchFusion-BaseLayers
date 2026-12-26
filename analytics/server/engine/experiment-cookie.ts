import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { useRuntimeConfig, type H3Event } from '#database/http'
import { CouchError, getDoc, putDoc } from './couch'
import { resolveEngineConfig } from './config'
import { mainDb } from './storage'

export const experimentCookiePrefix = 'cf_ab_'
export const maxExperimentAssignments = 8
export const assignmentLifetime = 90 * 86400
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const keys = new Map<string, Promise<string>>()

/** Store a dedicated signing key per analytics site so all Nitro workers agree. */
export async function experimentSecret(event: H3Event): Promise<string> {
    const config = await resolveEngineConfig(useRuntimeConfig(event))
    if (!config.loaded) return ''
    const db = mainDb(config)
    const id = 'secret:content-experiments:' + config.slug
    const key = db + '/' + id
    const load = async () => {
        const current = await getDoc<{secret: string}>(db, id)
        if (current?.secret) return current.secret
        const secret = randomBytes(32).toString('hex')
        try {
            await putDoc(db, {_id: id, type: 'experiment-signing-key', secret})
            return secret
        } catch (error) {
            if (!(error instanceof CouchError && error.status === 409)) throw error
            return (await getDoc<{secret: string}>(db, id))?.secret || ''
        }
    }
    let pending = keys.get(key)
    if (!pending) {
        pending = load()
        keys.set(key, pending)
    }
    try {
        const secret = await pending
        if (!secret) keys.delete(key)
        return secret
    } catch (error) {
        keys.delete(key)
        throw error
    }
}

function signature(id: string, payload: string, secret: string) {
    return createHmac('sha256', secret).update(id + '.' + payload).digest('base64url')
}

/** Each run has an independent random browser unit and an unbiased 50/50 assignment. */
export function issueExperimentAssignment(id: string, secret: string, now = Date.now()) {
    if (!uuid.test(id) || !secret) throw new Error('Invalid experiment assignment')
    const bytes = randomBytes(16)
    const variant = bytes[0]! % 2 ? 'B' as const : 'A' as const
    const unit = bytes.toString('hex')
    const payload = [variant, unit, Math.floor(now / 1000) + assignmentLifetime].join('.')
    return { variant, value: payload + '.' + signature(id, payload, secret) }
}

/** Authenticate expiry, run, arm and browser unit before exposing them to the collector. */
export function readExperimentAssignments(header: string, secret: string, now = Date.now()) {
    const result: Array<{id: string, variant: 'A' | 'B', unit: string, issuedAt: number}> = []
    if (!secret) return result
    for (const part of header.split(';')) {
        const [name, value] = part.trim().split('=')
        if (!name?.startsWith(experimentCookiePrefix) || !value) continue
        const id = name.slice(experimentCookiePrefix.length)
        if (!uuid.test(id)) continue
        const match = /^([AB])\.([a-f0-9]{32})\.(\d{10})\.([\w-]{43})$/.exec(value)
        if (!match || Number(match[3]) <= now / 1000) continue
        const signed = signature(id, value.slice(0, -44), secret)
        if (timingSafeEqual(Buffer.from(signed), Buffer.from(match[4]!))) {
            result.push({id, variant: match[1] as 'A' | 'B', unit: match[2]!,
                issuedAt: (Number(match[3]) - assignmentLifetime) * 1000})
        }
    }
    return result
}
