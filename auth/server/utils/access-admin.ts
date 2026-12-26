import { createError, setHeader, type H3Event, useRuntimeConfig } from '#database/http'
import { accessSettings, eligibleAccessUser } from './cloudflare-access'
import { assertAdminSession } from './assert-admin-session'

export async function accessAdmin(event: H3Event) {
  const settings = accessSettings(useRuntimeConfig(event))
  if (!settings) throw createError({ statusCode: 404 })
  const { session } = await assertAdminSession(event)
  if (!eligibleAccessUser(settings, session.userCtx.name)) throw createError({ statusCode: 403 })
  setHeader(event, 'cache-control', 'private, no-store')
  return settings
}
