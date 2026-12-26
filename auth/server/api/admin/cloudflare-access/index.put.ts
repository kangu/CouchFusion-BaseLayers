import { createError, defineEventHandler, getHeader, readBody } from '#database/http'
import { getDocument } from '#database/utils/couchdb'
import { accessAdmin } from '../../../utils/access-admin'
import { accessConfig, eligibleAccessUser, normalizeAccessEmail } from '../../../utils/cloudflare-access'

export default defineEventHandler(async event => {
  const settings = await accessAdmin(event)
  if (getHeader(event, 'x-couchfusion-mapping') !== '1' || getHeader(event, 'sec-fetch-site') === 'cross-site'
    || getHeader(event, 'origin') !== 'https://' + getHeader(event, 'host'))
    throw createError({ statusCode: 403, statusMessage: 'Same-origin request required' })
  const body = await readBody<{ email?: string; username?: string | null }>(event)
  const email = normalizeAccessEmail(body?.email)
  const username = body?.username
  if (username === null) {
    await accessConfig(settings.section, email, { method: 'DELETE' })
  } else {
    if (!eligibleAccessUser(settings, username)) throw createError({ statusCode: 400, statusMessage: 'Choose an eligible account' })
    const user = await getDocument('_users', 'org.couchdb.user:' + username)
    if (user?.type !== 'user' || user.name !== username) throw createError({ statusCode: 400, statusMessage: 'Account does not exist' })
    await accessConfig(settings.section, email, { method: 'PUT', body: JSON.stringify(JSON.stringify({ email, username })) })
  }
  return { ok: true }
})
