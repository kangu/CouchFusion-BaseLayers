import { defineEventHandler, setHeader, useRuntimeConfig } from '#database/http'
import { browserSessionName, readBrowserSession } from '#database/utils/browser-session'
import { logout } from '#database/utils/couchdb'

export default defineEventHandler(async (event) => {
  const name = browserSessionName(useRuntimeConfig(event))
  // Clear the browser cookie even when the upstream session is already gone.
  const secure = name.startsWith('__Host-') || process.env.NODE_ENV === 'production' ? '; Secure' : ''
  setHeader(event, 'Set-Cookie', name + '=; Path=/; HttpOnly' + secure + '; SameSite=Lax; Max-Age=0')
  if (event.context.cloudflareAccess) return { ok: true, cloudflareLogout: true }

  const authSessionCookie = readBrowserSession(event)
  if (!authSessionCookie) return { ok: true, message: 'No active session found' }
  const result = await logout({ authSessionCookie }).catch(() => null)
  return { ok: true, message: result?.ok ? 'Successfully logged out' : 'Session cleared locally' }
})
