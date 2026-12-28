import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEvent } from 'h3'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { contentHarness } from '../../_tests/setup/content'
import { buildContentPageDocument, seedContentPages } from '../../_tests/fixtures/content'
import type { CouchTestHarness } from '../../_tests/utils/couchdb'

const runtimeConfig = {
  dbLoginPrefix: '',
  public: {
    siteUrl: 'https://example.test',
    content: {},
  },
}

const appConfig = {
  content: {},
}

vi.mock('#imports', () => ({
  useRuntimeConfig: () => runtimeConfig,
  useAppConfig: () => appConfig,
}))

;(globalThis as any).useRuntimeConfig = () => runtimeConfig
;(globalThis as any).useAppConfig = () => appConfig

const resetHarness = async (harness: CouchTestHarness) => {
  await harness.teardown()
  const context = await harness.setup()
  runtimeConfig.dbLoginPrefix = context.loginPrefix
}

const createMockEvent = () => {
  const socket = new Socket()
  const req = new IncomingMessage(socket)
  req.method = 'GET'
  req.url = '/sitemap.xml'
  req.headers = {
    host: 'example.test',
  }

  const res = new ServerResponse(req)
  res.on('finish', () => socket.destroy())
  res.on('close', () => socket.destroy())
  const event = createEvent(req, res)
  event.context = {}
  return event
}

describe('sitemap draft pages', () => {
  beforeEach(async () => {
    await resetHarness(contentHarness)
    appConfig.content = {}
    runtimeConfig.public.siteUrl = 'https://example.test'
    delete (runtimeConfig as any).content
  })

  it('keeps the existing app route sources, aliases and headers without options', async () => {
    ;(runtimeConfig as any).content = { sitemap: { staticRoutes: ['/', '/legacy', '/admin', '/manual', '/draft'] } }
    appConfig.content = {
      manualIgnoredPrefixes: ['/manual'],
      sitemapExtraRoutes: [{ route: '/offers', lastmod: '2025-01-02' }, '/legacy/', '/login'],
    }
    await seedContentPages(contentHarness, [
      { path: '/story', updatedAt: '2026-03-01' },
      { path: '/draft', publicationState: 'draft' },
      { path: '/hidden', navigation: false },
      { path: '/skipped', meta: { sitemap: { exclude: true } } },
    ])
    const api = (await import('../server/api/sitemap.xml.get')).default
    const root = (await import('../server/routes/sitemap.xml')).default
    const event = createMockEvent()
    const xml = await root(event)
    expect(await api(createMockEvent())).toBe(xml)
    expect(event.node.res.getHeader('content-type')).toBe('application/xml; charset=utf-8')
    expect(event.node.res.getHeader('cache-control')).toContain('no-store')
    expect([...xml.matchAll(/<loc>https:\/\/example\.test([^<]+)<\/loc>/g)].map(match => match[1]))
      .toEqual(['/', '/legacy', '/offers', '/story'])
    expect(xml).toContain('<lastmod>2025-01-02T00:00:00.000Z</lastmod>')
  })

  it('accepts additive request-time routes without changing the default handler', async () => {
    ;(runtimeConfig as any).content = { sitemap: { staticRoutes: ['/existing'] } }
    appConfig.content = { autoIgnoredPrefixes: ['/item'], manualIgnoredPrefixes: ['/private'] }
    const { createSitemapHandler } = await import('../server/sitemap')
    const handler = createSitemapHandler({
      routes: async () => [{ path: '/item/one', updatedAt: '2026-12-01' }, '/private/data', '/login', '/api/user'],
    })
    const xml = await handler(createMockEvent())
    expect(xml).toContain('/existing</loc>')
    expect(xml).toContain('/item/one</loc>')
    expect(xml).toContain('<lastmod>2026-12-01T00:00:00.000Z</lastmod>')
    expect(xml).not.toMatch(/private|login|api\/user/)
    expect(await createSitemapHandler()(createMockEvent())).not.toContain('/item/one')
  })

  it('keeps the existing origin fallback and isolates an optional per-app override', async () => {
    runtimeConfig.public.siteUrl = ''
    appConfig.content = { sitemapExtraRoutes: ['/public'] }
    const { createSitemapHandler } = await import('../server/sitemap')
    const original = (await import('../server/api/sitemap.xml.get')).default
    const event = createMockEvent()
    event.node.req.headers['x-forwarded-host'] = 'proxy.example.test'
    event.node.req.headers['x-forwarded-proto'] = 'http'
    expect(await original(event)).toContain('<loc>http://proxy.example.test/public</loc>')
    const custom = createSitemapHandler({ origin: () => 'https://chosen.example.test/' })
    expect(await custom(createMockEvent())).toContain('<loc>https://chosen.example.test/public</loc>')
    expect(await original(createMockEvent())).toContain('<loc>https://example.test/public</loc>')
  })

  it('can disable discovery and accept only selected content alongside explicit routes', async () => {
    ;(runtimeConfig as any).content = { sitemap: { staticRoutes: ['/account'] } }
    appConfig.content = { sitemapExtraRoutes: ['/obsolete'] }
    await seedContentPages(contentHarness, [{ path: '/listed' }, { path: '/omit' }])
    const { createSitemapHandler } = await import('../server/sitemap')
    const xml = await createSitemapHandler({
      includeConfiguredRoutes: false,
      includeContent: ({ path }) => path === '/listed',
      routes: () => ['/explicit'],
    })(createMockEvent())
    expect(xml).toContain('/listed</loc>')
    expect(xml).toContain('/explicit</loc>')
    expect(xml).not.toMatch(/account|obsolete|omit/)
  })

  it('rejects malformed, remote and noncanonical provider paths before normalization', async () => {
    const { createSitemapHandler } = await import('../server/sitemap')
    const xml = await createSitemapHandler({
      routes: () => ['', 'relative', 'https://other.invalid', '//other.invalid', '/p/../admin', '/p/%2e%2e/admin',
        '/%61dmin/secret', '/p/%2fadmin', '/p/%252fadmin', '/p%5Cadmin', '/p?secret', '/fragment#id',
        '/bad%', '/a//b', '/fine/', '/fine'],
    })(createMockEvent())
    expect([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1])).toEqual(['https://example.test/fine'])
  })

  it('prevents internal groups from returning through any route source', async () => {
    const master = { ...buildContentPageDocument({ path: '/block' }), publicationState: 'internal' }
    const localized = {
      ...buildContentPageDocument({ path: '/fr/block', publicationState: 'published' }),
      _id: master._id + '::fr',
      meta: { contentI18n: { basePath: '/block' } },
    }
    await contentHarness.seedDocuments([master, localized])
    ;(runtimeConfig as any).content = { sitemap: { staticRoutes: ['/block'] } }
    appConfig.content = { sitemapExtraRoutes: ['/fr/block'] }
    const { createSitemapHandler } = await import('../server/sitemap')
    const xml = await createSitemapHandler({ routes: () => ['/block', '/fr/block', '/live'] })(createMockEvent())
    expect(xml).not.toContain('block')
    expect(xml).toContain('/live</loc>')
  })

  it('excludes draft content pages from the sitemap', async () => {
    await seedContentPages(contentHarness, [
      {
        path: '/published-story',
        title: 'Published Story',
        publicationState: 'published',
      },
      {
        path: '/draft-story',
        title: 'Draft Story',
        publicationState: 'draft',
      },
    ])

    const handler = (await import('../server/api/sitemap.xml.get')).default
    const xml = await handler(createMockEvent())

    expect(xml).toContain('https://example.test/published-story')
    expect(xml).not.toContain('https://example.test/draft-story')
  })

  it('excludes localized routes when the page group is draft', async () => {
    const master = buildContentPageDocument({
      path: '/localized-draft',
      title: 'Localized Draft',
      publicationState: 'draft',
    })
    const localized = {
      ...buildContentPageDocument({
        path: '/ro/localized-draft',
        title: 'Localized Draft RO',
        publicationState: 'published',
      }),
      _id: `${master._id}::ro`,
      meta: {
        contentI18n: {
          version: 1,
          masterId: master._id,
          locale: 'ro',
          basePath: '/localized-draft',
          defaultLocale: 'en',
          fixedBodyPaths: [],
          updatedAtByLocale: {
            en: master.updatedAt,
            ro: master.updatedAt,
          },
        },
      },
    }

    await contentHarness.seedDocuments([master, localized])

    const handler = (await import('../server/api/sitemap.xml.get')).default
    const xml = await handler(createMockEvent())

    expect(xml).not.toContain('https://example.test/localized-draft')
    expect(xml).not.toContain('https://example.test/ro/localized-draft')
  })
})
