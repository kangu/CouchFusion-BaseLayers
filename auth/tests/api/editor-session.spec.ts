import { createServer, type Server } from 'node:http'
import { createApp, toNodeListener } from 'h3'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createCouchTestHarness } from '../../../_tests/utils/couchdb'
import { seedAdminUser, seedUserWithRoles } from '../../../_tests/fixtures/auth'
import signIn from '../../server/api/login-with-password.post'
import currentUser from '../../server/api/login.get'

vi.mock('../../server/utils/session-cookie', () => ({ issueSessionCookie: vi.fn(async () => true) }))

const harness = createCouchTestHarness({ namespace: 'editor', databaseSuffix: 'login-limits' })
let server: Server
let url: string
beforeAll(async () => {
  const { loginPrefix } = await harness.setup()
  vi.stubGlobal('useRuntimeConfig', () => ({ dbLoginPrefix: loginPrefix }))
  const app = createApp()
  app.use('/login', signIn)
  app.use('/user', currentUser)
  server = createServer(toNodeListener(app))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterAll(async () => {
  server?.close()
  vi.unstubAllGlobals()
  await harness.teardown()
})

const login = (username: string, password: string) => fetch(`${url}/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username, password }),
})
const session = (setCookie: string) => fetch(`${url}/user`, {
  headers: { cookie: setCookie.split(';')[0]! },
})

describe('site editor sign-in', () => {
  it('accepts the short name and recognizes the site cookie', async () => {
    const user = await seedUserWithRoles(harness, ['editor'], { username: `${harness.loginPrefix}writer` })
    expect((await login('writer', user.password)).status).toBe(200)
    expect((await session(user.setCookie!)).status).toBe(200)
  })

  it('rejects another site’s editor, including a cookie shared by localhost ports', async () => {
    const user = await seedUserWithRoles(harness, ['editor'], { username: `other-${harness.loginPrefix}-writer` })
    expect((await login(user.username, user.password)).status).toBe(401)
    expect((await session(user.setCookie!)).status).toBe(401)
  })

  it('preserves existing administrator sign-in without a site prefix', async () => {
    const user = await seedAdminUser(harness, { username: `admin-${harness.loginPrefix}` })
    expect((await login(user.username, user.password)).status).toBe(200)
    expect((await session(user.setCookie!)).status).toBe(200)
  })
})
