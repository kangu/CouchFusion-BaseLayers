import { afterEach, describe, expect, it, vi } from 'vitest'
import { couchDBRequest, getDocument } from '#database/utils/couchdb'
import { mappedAccessUser } from './cloudflare-access'

vi.mock('#database/utils/couchdb', () => ({ couchDBRequest: vi.fn(), getDocument: vi.fn() }))
const settings = { issuer: 'https://team.cloudflareaccess.com', audience: 'abc', section: 'cf_access_demo', prefix: 'demo-', usernames: ['editor'] }
const email = 'a@example.com'
function mapping(username: string) {
  vi.mocked(couchDBRequest).mockResolvedValue(Response.json(JSON.stringify({ email, username })))
}
afterEach(() => vi.resetAllMocks())
describe('site account mapping', () => {
  it.each(['editor', 'demo-user'])('resolves an existing eligible account %s', async name => {
    mapping(name)
    vi.mocked(getDocument).mockResolvedValue({ _id: 'org.couchdb.user:' + name, name, type: 'user' })
    expect((await mappedAccessUser(settings, email)).name).toBe(name)
  })
  it('ignores accounts from another site', async () => {
    mapping('other-admin')
    await expect(mappedAccessUser(settings, email)).rejects.toMatchObject({ statusCode: 403 })
    expect(getDocument).not.toHaveBeenCalled()
  })
  it('rejects a removed account or absent link', async () => {
    mapping('editor')
    vi.mocked(getDocument).mockResolvedValue(null)
    await expect(mappedAccessUser(settings, email)).rejects.toMatchObject({ statusCode: 403 })
    vi.mocked(couchDBRequest).mockResolvedValue(new Response(null, { status: 404 }))
    await expect(mappedAccessUser(settings, email)).rejects.toMatchObject({ statusCode: 403 })
  })
})
