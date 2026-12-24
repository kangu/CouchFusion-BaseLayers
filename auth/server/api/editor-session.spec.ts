import { createServer, type Server } from 'node:http'
import { createApp, toNodeListener } from 'h3'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { contentHarness } from '../../../_tests/setup/content'
import { seedAdminUser, seedUserWithRoles } from '../../../_tests/fixtures/auth'
import signIn from './login-with-password.post'
import currentUser from './login.get'

vi.mock('../utils/session-cookie', () => ({ issueSessionCookie: vi.fn(async () => true) }))

let server: Server
let url: string
beforeAll(async () => {
  vi.stubGlobal('useRuntimeConfig', () => ({ dbLoginPrefix: `${contentHarness.loginPrefix}-` }))
  const app = createApp()
  app.use('/login', signIn)
  app.use('/user', currentUser)
  server = createServer(toNodeListener(app))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterAll(() => {
  server?.close()
  vi.unstubAllGlobals()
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
    const user = await seedUserWithRoles(contentHarness, ['editor'], { username: `${contentHarness.loginPrefix}-writer` })
    expect((await login('writer', user.password)).status).toBe(200)
    expect((await session(user.setCookie!)).status).toBe(200)
  })

  it('rejects another site’s editor, including a cookie shared by localhost ports', async () => {
    const user = await seedUserWithRoles(contentHarness, ['editor'], { username: `other-${contentHarness.loginPrefix}-writer` })
    expect((await login(user.username, user.password)).status).toBe(401)
    expect((await session(user.setCookie!)).status).toBe(401)
  })

  it('preserves existing administrator sign-in without a site prefix', async () => {
    const user = await seedAdminUser(contentHarness, { username: `admin-${contentHarness.loginPrefix}` })
    expect((await login(user.username, user.password)).status).toBe(200)
    expect((await session(user.setCookie!)).status).toBe(200)
  })
})
