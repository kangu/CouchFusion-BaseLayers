import {
  createError,
  defineEventHandler,
  getHeader,
  getMethod,
  getRequestURL,
  sendRedirect,
  setHeader,
  setRequestCookieHeader,
  useRuntimeConfig,
} from '#database/http'
import { browserSessionName } from '#database/utils/browser-session'
import { generateAuthSessionCookie } from '#database/utils/couchdb'
import { accessSettings, mappedAccessUser, verifiedAccessEmail } from '../utils/cloudflare-access'
import { resolveCookieSecret, resolveCookieSalt } from '../utils/session-cookie'

export default defineEventHandler(async event => {
  const config = useRuntimeConfig(event)
  const settings = accessSettings(config)
  if (!settings) return
  const assertion = getHeader(event, 'cf-access-jwt-assertion')
  // The protected ingress requires Access. Internal Nitro fetches can carry the
  // request-scoped CouchDB cookie, and other ingresses keep conventional login.
  if (!assertion) return
  const email = await verifiedAccessEmail(assertion, settings.issuer, settings.audience)
  const user = await mappedAccessUser(settings, email)
  if (!['GET', 'HEAD', 'OPTIONS'].includes(getMethod(event))) {
    const origin = getHeader(event, 'origin')
    if (getHeader(event, 'sec-fetch-site') === 'cross-site' || (origin && origin !== 'https://' + getHeader(event, 'host')))
      throw createError({ statusCode: 403, statusMessage: 'Cross-origin request denied' })
  }
  const name = String(user.name)
  const [secret, salt] = await Promise.all([resolveCookieSecret(), settings.usernames.includes(name) ? resolveCookieSalt(name, user.salt) : user.salt])
  if (!secret || typeof salt !== 'string' || !salt || name.includes(':')) throw createError({ statusCode: 503, statusMessage: 'Session unavailable' })

  // Only downstream handlers receive this credential. The browser continues to
  // authenticate with Access, so a removed mapping takes effect on its next request.
  const prefix = browserSessionName(config) + '='
  const cookie = generateAuthSessionCookie(name, secret, salt, 0).split(';')[0]!.replace(/^AuthSession=/, prefix)
  const others = (getHeader(event, 'cookie') || '').split(';').map(part => part.trim())
    .filter(part => part && !part.startsWith(prefix))
  setRequestCookieHeader(event, [...others, cookie].join('; '))
  event.context.cloudflareAccess = true
  setHeader(event, 'cache-control', 'private, no-store')
  const path = getRequestURL(event).pathname
  if (getMethod(event) === 'GET' && (path === '/login' || (path === '/' && config.cloudflareAccessRedirectHome)))
    return sendRedirect(event, config.public.authDefaultRedirectPath || '/admin', 302)
})
