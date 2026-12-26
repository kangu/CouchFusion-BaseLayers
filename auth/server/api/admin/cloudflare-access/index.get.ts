import { getAllDocs } from '#database/utils/couchdb'
import { createError, defineEventHandler } from '#database/http'
import { accessAdmin } from '../../../utils/access-admin'
import { accessConfig, type AccessMapping } from '../../../utils/cloudflare-access'

export default defineEventHandler(async event => {
  const { section, usernames, prefix } = await accessAdmin(event)
  const values = await accessConfig(section) || {}
  const mappings = Object.values(values).map(value => JSON.parse(String(value)) as AccessMapping)
  const userPrefix = 'org.couchdb.user:'
  const rows = prefix ? await getAllDocs('_users', { startkey: userPrefix + prefix, endkey: userPrefix + prefix + '\uffff' }) : { rows: [] }
  if (!rows) throw createError({ statusCode: 503, statusMessage: 'Could not list accounts' })
  const accounts = [...new Set([...usernames, ...rows.rows.flatMap(row => row.id ? [row.id.slice(userPrefix.length)] : [])])].sort()
  return { usernames: accounts, mappings: mappings.sort((a, b) => a.email.localeCompare(b.email)) }
})
