import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDocument, getAllDocs, getDocument, putDocument } from '#database/utils/couchdb'
import { contentHarness } from '../../_tests/setup/content'
import { buildContentPageDocument } from '../../_tests/fixtures/content'
import { contentIdFromPath } from '../utils/page-documents'
import { saveLocalizedPageDocument } from '../server/utils/content-pages-save'
import { initializeStarterHomepage } from '../server/utils/starter-homepage'

const i18n = { defaultLocale: 'en', locales: ['en', 'ro'] }
const config = { dbLoginPrefix: '', content: { i18n }, public: { content: { i18n } } }
vi.mock('#imports', () => ({ useRuntimeConfig: () => config, useAppConfig: () => ({}) }))
vi.stubGlobal('useRuntimeConfig', () => config)

const home = {
  title: 'Home',
  description: 'A new site.',
  body: [['analytics-example', { __builderSectionId: 'welcome', heading: 'Welcome', text: 'Edit me', showCounter: false }]],
  meta: { builder: { sectionNamesById: { welcome: 'Welcome' } } },
}
const database = () => `${config.dbLoginPrefix}-content`
const rootId = contentIdFromPath('/')
const readHome = () => getDocument(database(), rootId)
beforeEach(async () => {
  await contentHarness.teardown()
  config.dbLoginPrefix = (await contentHarness.setup()).loginPrefix
})

describe('optional starter homepage', () => {
  it('holds concurrent first reads until the page exists, then detaches the startup hook', async () => {
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
    vi.stubGlobal('useRuntimeConfig', () => ({ ...config, content: { i18n, starterHomepage: home } }))
    const detach = vi.fn()
    const hook = vi.fn((_name: string, _listener: (event: { path: string }) => Promise<void> | undefined) => detach)
    try {
      const { default: init } = await import('../server/plugins/init')
      const ready = init({ hooks: { hook } } as Parameters<typeof init>[0])
      expect(hook).toHaveBeenCalledWith('request', expect.any(Function))
      const onRequest = hook.mock.calls[0]![1]
      const firstRead = onRequest({ path: '/?first=true' })
      expect(firstRead).toBeInstanceOf(Promise)
      expect(onRequest({ path: '/api/content/pages?path=%2F' })).toBe(firstRead)
      expect(onRequest({ path: '/favicon.ico' })).toBeUndefined()
      expect(detach).not.toHaveBeenCalled()
      await firstRead
      expect(await readHome()).toMatchObject({ title: home.title })
      await ready
      expect(detach).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
      vi.stubGlobal('useRuntimeConfig', () => config)
    }
  })

  it('does nothing without a starter and never seeds an empty body', async () => {
    await initializeStarterHomepage(undefined)
    await initializeStarterHomepage(false)
    await initializeStarterHomepage({ ...home, body: [] })
    expect(await readHome()).toBeNull()
  })

  it('creates a single published page through the editor and keeps future changes', async () => {
    await Promise.all([initializeStarterHomepage(home), initializeStarterHomepage(home)])
    const saved = await readHome()
    expect(saved).toMatchObject({
      _id: rootId, title: 'Home', path: '/', publicationState: 'published',
      meta: home.meta, seo: { title: home.title, description: home.description },
      body: { type: 'minimal', value: home.body },
    })
    await initializeStarterHomepage(home)
    expect(await readHome()).toEqual(saved)

    await saveLocalizedPageDocument({
      document: { path: '/', title: 'My site', body: { type: 'minimal', value: [['h1', {}, 'Edited']] } },
    }, { isCreate: false })
    const edited = await readHome()
    expect(edited).toMatchObject({ title: 'My site', body: { value: [['h1', {}, 'Edited']] } })
    await initializeStarterHomepage(home)
    expect(await readHome()).toEqual(edited)
  })

  it.each([
    ['draft homepage', '/', rootId],
    ['legacy root', '/', 'page-/'],
    ['existing content without a homepage', '/about', contentIdFromPath('/about')],
  ])('does not change a database with %s', async (_label, path, id) => {
    await putDocument(database(), { ...buildContentPageDocument({ path, publicationState: 'draft' }), _id: id })
    const original = await getAllDocs(database())
    await initializeStarterHomepage(home)
    expect(await getAllDocs(database())).toEqual(original)
  })

  it('respects intentional deletions even if the only remaining document is the design', async () => {
    const created = await putDocument(database(), buildContentPageDocument({ path: '/' }))
    await deleteDocument(database(), rootId, created.rev!)
    await initializeStarterHomepage(home)
    expect(await readHome()).toBeNull()
  })
})
