import { defineEventHandler, createError, readBody } from '#core/server/http'
import { requireAdmin, assertCookieMutation } from '#core/server/auth'
import { getCouchDBSettings } from '#core/server/settings'
import { getBootstrapConfig } from '#core/server/client'

interface RemoteDbsPayload {
  host: string
  username: string
  password: string
}

const normalizeHost = (value: string): string => {
  const trimmed = value.trim()
  if (!trimmed) {
    return ''
  }

  if (trimmed.startsWith('http://')) {
    return ''
  }

  if (trimmed.startsWith('https://')) {
    return trimmed.replace(/\/+$/, '')
  }

  return `https://${trimmed}`.replace(/\/+$/, '')
}

const matchesManagedDbName = (name: string, dbLoginPrefix: string): boolean => {
  if (name === '_users') {
    return true
  }

  // Use an extra "-" to account for staging names and avoid prefix collisions.
  return dbLoginPrefix ? name.startsWith(`${dbLoginPrefix}-`) : false
}

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const settings = await getCouchDBSettings(event)
  if (!settings.features.dataSync)
    throw createError({
      statusCode: 404,
      statusMessage: 'Data Sync is disabled',
    })
  assertCookieMutation(event)

  const localCouchUrl = 'http://localhost:5984'
  const localAdminAuth = getBootstrapConfig().adminAuth
  const dbLoginPrefix = settings.auth.userPrefix

  const body = (await readBody(event)) as RemoteDbsPayload | null

  if (!body) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing request body.',
    })
  }

  const host = typeof body.host === 'string' ? body.host : ''
  const username = typeof body.username === 'string' ? body.username : ''
  const password = typeof body.password === 'string' ? body.password : ''

  const normalizedHost = normalizeHost(host)

  if (!normalizedHost) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Remote host must use https://',
    })
  }

  if (!username || !password) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Username and password are required.',
    })
  }

  const authHeader = `Basic ${Buffer.from(`${username}:${password}`).toString(
    'base64',
  )}`

  // A host that does not resolve or answer is a readable 502, not a bare 500.
  let remoteResponse: Response
  try {
    remoteResponse = await fetch(`${normalizedHost}/_all_dbs`, {
      headers: {
        Authorization: authHeader,
      },
      signal: AbortSignal.timeout(15_000),
    })
  } catch (error) {
    const reason =
      error instanceof Error && error.name === 'TimeoutError'
        ? 'it did not answer within 15 seconds'
        : 'the address could not be reached'
    throw createError({
      statusCode: 502,
      statusMessage: `No answer from ${new URL(normalizedHost).host}: ${reason}.`,
    })
  }

  if (!remoteResponse.ok) {
    const detail = await remoteResponse.text()
    throw createError({
      statusCode: remoteResponse.status,
      statusMessage: detail || 'Remote CouchDB request failed.',
    })
  }

  if (!localCouchUrl || !localAdminAuth) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Local CouchDB configuration missing.',
    })
  }

  const localResponse = await fetch(`${localCouchUrl}/_all_dbs`, {
    headers: {
      Authorization: `Basic ${localAdminAuth}`,
    },
  })

  if (!localResponse.ok) {
    const detail = await localResponse.text()
    throw createError({
      statusCode: localResponse.status,
      statusMessage: detail || 'Local CouchDB request failed.',
    })
  }

  const remotePayload = await remoteResponse.json()
  const localPayload = await localResponse.json()

  if (!Array.isArray(remotePayload) || !Array.isArray(localPayload)) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Unexpected response from CouchDB host.',
    })
  }

  const remoteDatabases = remotePayload.filter((name: string) =>
    matchesManagedDbName(name, dbLoginPrefix),
  )
  const localDatabases = localPayload.filter((name: string) =>
    matchesManagedDbName(name, dbLoginPrefix),
  )
  const databases = Array.from(
    new Set([...remoteDatabases, ...localDatabases]),
  ).sort((a, b) => a.localeCompare(b))

  return {
    databases,
    remoteDatabases,
    localDatabases,
  }
})
