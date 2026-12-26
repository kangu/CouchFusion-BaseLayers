import { createHash } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { createError } from '#database/http'
import { couchDBRequest, getDocument } from '#database/utils/couchdb'

export function normalizeAccessEmail(input: unknown) {
  const email = typeof input === 'string' ? input.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw createError({ statusCode: 400, statusMessage: 'Invalid email address' })
  return email
}

export function accessSettings(config: Record<string, any>) {
  if (config.siteMode === 'public' || !config.cloudflareAccessIssuer && !config.cloudflareAccessAudience) return null
  const issuer = String(config.cloudflareAccessIssuer).replace(/\/$/, '')
  const audience = config.cloudflareAccessAudience
  const slug = config.public?.appSlug
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !audience || !/^[a-z0-9_-]+$/.test(slug ?? ''))
    throw createError({ statusCode: 503, statusMessage: 'Invalid Cloudflare Access configuration' })
  const usernames = String(config.cloudflareAccessUsers || '').split(',').map(name => name.trim()).filter(Boolean)
  const prefix = typeof config.dbLoginPrefix === 'string' ? config.dbLoginPrefix : ''
  return { issuer, audience, usernames, prefix, section: 'cf_access_' + slug }
}

export function eligibleAccessUser(settings: NonNullable<ReturnType<typeof accessSettings>>, name: unknown): name is string {
  return typeof name === 'string' && !!name && !name.includes(':') &&
    (settings.usernames.includes(name) || (!!settings.prefix && name.startsWith(settings.prefix)))
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>()
export async function verifiedAccessEmail(token: string, issuer: string, audience: string, resolveKey?: JWTVerifyGetKey) {
  if (!resolveKey) {
    if (!keySets.has(issuer)) keySets.set(issuer, createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer)))
    resolveKey = keySets.get(issuer)!
  }
  try {
    const { payload } = await jwtVerify(token, resolveKey, {
      issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'sub', 'email'],
    })
    if (payload.type !== 'app' || typeof payload.sub !== 'string' || !payload.sub) throw Error()
    return normalizeAccessEmail(payload.email)
  } catch {
    throw createError({ statusCode: 403, statusMessage: 'Invalid Cloudflare Access identity' })
  }
}

export interface AccessMapping { email: string; username: string }

// CouchDB node configuration is writable only by operators, independently of database ACLs.
export async function accessConfig(section: string, email?: string, options?: RequestInit) {
  const base = (process.env.COUCHDB_URL || 'http://localhost:5984').replace(/\/$/, '')
  const key = email ? '/' + createHash('sha256').update(email).digest('hex') : ''
  const response = await couchDBRequest(base + '/_node/_local/_config/' + section + key, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(5000),
  })
  if (response.status === 404 && options?.method !== 'PUT') return null
  if (!response.ok) throw createError({ statusCode: 503, statusMessage: 'Could not access the mapping configuration' })
  return response.json()
}

export async function mappedAccessUser(settings: NonNullable<ReturnType<typeof accessSettings>>, email: string) {
  const value = await accessConfig(settings.section, email)
  const mapping: AccessMapping | null = value ? JSON.parse(value) : null
  if (mapping?.email === email && eligibleAccessUser(settings, mapping.username)) {
    const user = await getDocument('_users', 'org.couchdb.user:' + mapping.username)
    if (user?.name === mapping.username && user.type === 'user') return user
  }
  throw createError({ statusCode: 403, statusMessage: 'No active account is linked to this email' })
}
