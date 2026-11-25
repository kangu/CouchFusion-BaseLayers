import { beforeAll, describe, expect, it } from 'vitest'
import { generateKeyPair, SignJWT } from 'jose'
import { accessSettings, verifiedAccessEmail } from './cloudflare-access'

describe('Cloudflare Access identity', () => {
  const issuer = 'https://example.cloudflareaccess.com'
  let keys: Awaited<ReturnType<typeof generateKeyPair>>
  beforeAll(async () => { keys = await generateKeyPair('RS256') })
  async function verify(claims = {}, key = keys.privateKey) {
    const token = await new SignJWT({ iss: issuer, aud: 'admin', exp: Math.floor(Date.now()/1000)+60,
      sub: 'user', type: 'app', email: 'Editor@Example.com', ...claims })
      .setProtectedHeader({ alg: 'RS256' }).sign(key)
    return verifiedAccessEmail(token, issuer, 'admin', async () => keys.publicKey)
  }
  it('normalizes a verified email', async () => expect(await verify()).toBe('editor@example.com'))
  it.each([{ iss: 'other' }, { aud: 'public' }, { exp: 0 }, { exp: undefined }, { nbf: 9999999999 },
    { type: 'service' }, { sub: '' }, { email: undefined }])('rejects invalid claims %o', async claims => {
    await expect(verify(claims)).rejects.toMatchObject({ statusCode: 403 })
  })
  it('rejects another signing key', async () => {
    const other = await generateKeyPair('RS256')
    await expect(verify({}, other.privateKey)).rejects.toMatchObject({ statusCode: 403 })
  })
  it('requires explicit configuration and disables public builds', () => {
    expect(accessSettings({})).toBeNull()
    expect(accessSettings({ siteMode: 'public', cloudflareAccessIssuer: issuer })).toBeNull()
    expect(() => accessSettings({ cloudflareAccessIssuer: issuer })).toThrow()
  })
})
