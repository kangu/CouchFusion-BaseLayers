import { describe, expect, it, vi } from 'vitest'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import { getDocument, getView, putDocument } from '#database/utils/couchdb'
import { seedUserWithRoles } from '../../_tests/fixtures/auth'
import { contentHarness, getContentTestContext } from '../../_tests/setup/content'
import { getContentExperiment, listContentExperiments, resolveActiveContentExperiment, saveContentExperiment } from '../server/utils/content-experiments'
import { applyExperimentCopyChange } from '../server/utils/content-experiment-pages'
import { lookupExperimentGoal } from '../server/utils/content-experiment-goals'
import publicDelivery from "../runtime/experiments/delivery.get"
import experimentRead from '../server/api/content/experiment.get'
import experimentWrite from '../server/api/content/experiment.post'
import registry from '../server/api/content/experiment-registry.get'

const runtimeConfig = () => ({
    public: { content: { experiments: { enabled: true } } },
    dbLoginPrefix: getContentTestContext().loginPrefix,
    content: { i18n: { defaultLocale: 'en', locales: ['en', 'ro'] } },
})
vi.stubGlobal('useRuntimeConfig', runtimeConfig)
const db = () => getContentTestContext().databaseName
const body = (headline: string) => ({ type: 'minimal' as const, value: [['cover', { headline }]] })
const input = (path: string) => ({ path, locale: 'en', variantPath: path, name: 'Test heading', active: true })
const goal = { id: 'signup', name: 'Signup', type: 'path' as const, value: '/done' }
const goalForSite = async () => ({ siteId: 'example', goal })

async function page(id: string, headline: string, other: Record<string, unknown> = {}) {
    const existing = await getDocument(db(), id)
    await putDocument(db(), { _id: id, ...existing, type: 'page', body: body(headline), ...other })
}

function event() {
    const req = new IncomingMessage(new Socket())
    req.url = '/api/content/experiment?path=/'
    req.headers = {}
    return createEvent(req, new ServerResponse(req))
}

describe('content experiment lifecycle', () => {
    it('freezes localized homepage A and B and the authoritative goal, while keeping both documents outside the page view', async () => {
        await page('page-/', 'Old master', { path: '/' })
        await page('page-/::ro', 'Bun venit', { path: '/ro' })
        const options = { ...input('/ro'), locale: 'ro', goalId: 'signup', copyChange: { from: 'Bun venit', to: 'Salut' } }
        const experiment = await saveContentExperiment(options, goalForSite)
        expect(experiment).toMatchObject({ path: '/', locale: 'ro', variantPath: '/', siteId: 'example', goal })
        expect(await getContentExperiment('/', 'ro')).toEqual(experiment)
        await page('page-/::ro', 'Changed later')
        expect((await resolveActiveContentExperiment('/', 'ro'))?.bodies).toEqual({ A: body('Bun venit'), B: body('Salut') })
        expect((await getDocument(db(), 'page-/::ro'))?.body).toEqual(body('Changed later'))
        expect(await resolveActiveContentExperiment('/', 'en')).toBeNull()
        const listed = await getView(db(), 'content', 'by_path')
        expect(listed?.rows.every(row => row.id?.startsWith('page-'))).toBe(true)
    })

    it('serializes concurrent launches, allows stop after unpublication and preserves historic identities on relaunch', async () => {
        await page('page-/race', 'A', { path: '/race' })
        const options = input('/race')
        const draft = await saveContentExperiment({ ...options, active: false }, goalForSite)
        expect((await listContentExperiments()).some(run => run.id === draft.id)).toBe(false)
        const launches = await Promise.allSettled(Array.from({ length: 2 }, () =>
            saveContentExperiment({ ...options, rev: draft.rev }, goalForSite)))
        expect(launches.filter(result => result.status === 'fulfilled')).toHaveLength(1)
        expect(launches.find(result => result.status === 'rejected')).toMatchObject({ reason: { statusCode: 409 } })
        const active = (await getContentExperiment('/race', 'en'))!
        expect(await resolveActiveContentExperiment('/race', 'en')).toMatchObject({ bodies: { A: body('A'), B: body('A') } })
        await page('page-/race', 'A', { publicationState: 'draft' })
        expect(await resolveActiveContentExperiment('/race', 'en')).toBeNull()
        await expect(saveContentExperiment({ ...options, active: false, rev: draft.rev }, goalForSite)).rejects.toMatchObject({ statusCode: 409 })
        await expect(saveContentExperiment({ ...options, active: false, rev: active.rev }, goalForSite)).rejects.toMatchObject({ statusCode: 400 })
        const stopped = await saveContentExperiment({ ...options, active: false, winner: 'A', rev: active.rev }, goalForSite)
        expect(stopped.id).toBe(active.id)
        await page('page-/race', 'A2', { publicationState: 'published' })
        const second = await saveContentExperiment({ ...options, rev: stopped.rev }, goalForSite)
        expect(second.id).not.toBe(active.id)
        expect((await listContentExperiments()).filter(run => run.path === '/race')).toEqual([stopped, second])
    })

    it('refuses restricted pages, redirects, missing translations and invalid lookups at launch and delivery', async () => {
        const options = { ...input('/eligible'), variantPath: '/alternative' }
        await page('page-/eligible', 'A', { path: '/eligible' })
        await page('page-/alternative', 'B', { path: '/alternative' })
        for (const invalid of [{ locale: 'ro' }, { locale: 'it' }, { variantPath: '/alternative::ro' }, { variantPath: 'https://site.test' }]) {
            await expect(saveContentExperiment({ ...options, ...invalid }, goalForSite)).rejects.toMatchObject({ statusCode: 400 })
        }
        await page('page-/alternative', 'B', { meta: { routeAccess: { mode: 'entry-session' } } })
        await expect(saveContentExperiment(options, goalForSite)).rejects.toMatchObject({ statusCode: 400 })
        await page('page-/alternative', 'B', { meta: {} })
        await saveContentExperiment(options, goalForSite)
        for (const change of [{ publicationState: 'draft' }, { publicationState: 'internal' }, { meta: { redirectTo: '/elsewhere' } }, { meta: { routeAccess: false } }]) {
            await page('page-/alternative', 'B', { publicationState: 'published', meta: {}, ...change })
            expect(await resolveActiveContentExperiment('/eligible', 'en')).toBeNull()
        }
    })

    it('freezes reviewed localized edits verbatim and atomically archives a running experiment on explicit replacement', async () => {
        const path = '/review'
        await page('page-/review', 'Published default', { path })
        await page('page-/review::ro', 'Titlu', { path: '/ro/review' })
        const options = { ...input(path), locale: 'ro' }
        const original = await saveContentExperiment(options, goalForSite)
        const replacement = {
            ...options, rev: original.rev, baseBody: body('Titlu'),
            editedBody: { type: 'minimal', value: [['cover', { headline: 'Salut' }, ['p', {}, 'Nou']], ['footer', {}]] },
        }
        await expect(saveContentExperiment(replacement, goalForSite)).rejects.toMatchObject({ statusCode: 400 })
        expect(await getContentExperiment(path, 'ro')).toEqual(original)
        const attempts = await Promise.allSettled(Array.from({ length: 2 }, () =>
            saveContentExperiment({ ...replacement, replaceActive: true }, goalForSite)))
        expect(attempts.filter(result => result.status === 'fulfilled')).toHaveLength(1)
        expect(attempts.find(result => result.status === 'rejected')).toMatchObject({ reason: { statusCode: 409 } })
        const active = (await getContentExperiment(path, 'ro'))!
        expect(active.id).not.toBe(original.id)
        expect((await listContentExperiments()).filter(run => run.path === path))
            .toEqual([{ ...original, active: false }, active])
        expect(await resolveActiveContentExperiment(path, 'ro')).toMatchObject({
            bodies: { A: replacement.baseBody, B: replacement.editedBody },
        })
        expect((await getDocument(db(), 'page-/review::ro'))?.body).toEqual(replacement.baseBody)
    })

    it('checks the reviewed A and body shape before accepting B, and compares props independently of key order', async () => {
        const path = '/review-check'
        const baseBody = { type: 'minimal', value: [['h1', { id: 'head', class: 'large' }, 'Headline']] }
        const reordered = { type: 'minimal', value: [['h1', { class: 'large', id: 'head' }, 'Headline']] }
        const editedBody = body('Edited')
        await page('page-/review-check', '', { path, body: baseBody })
        const options = { ...input(path), baseBody, editedBody }
        for (const invalid of [
            { editedBody: null }, { baseBody: undefined }, { editedBody: { type: 'minimal', value: [[42]] } },
            { baseBody: { type: 'bad', value: [] } }, { editedBody: reordered }, { variantPath: '/elsewhere' },
            { copyChange: { from: 'A', to: 'B' } }, { active: false }, { replaceActive: true },
        ]) {
            await expect(saveContentExperiment({ ...options, ...invalid }, goalForSite)).rejects.toMatchObject({ statusCode: 400 })
        }
        await expect(saveContentExperiment({ ...options, baseBody: body('Earlier') }, goalForSite)).rejects.toMatchObject({
            statusCode: 409, data: { code: 'stale_base_body' },
        })
        expect(await getContentExperiment(path, 'en')).toBeNull()
        const active = await saveContentExperiment({ ...options, baseBody: reordered }, goalForSite)
        expect(await resolveActiveContentExperiment(path, 'en')).toMatchObject({ experiment: active, bodies: { A: baseBody, B: editedBody } })
    })

    it('returns only the reviewed semantic changes to an editor after reopening and pausing a full-body run', async () => {
        const path = '/saved-review'
        await page('page-/saved-review', 'Before', { path })
        // The builder has added a section ID while loading the otherwise untouched page.
        const normalized = (headline: string) => ({
            type: 'minimal', value: [['cover', { headline, __builderSectionId: 'section-1' }]],
        })
        const options = { ...input(path), baseBody: body('Before'), reviewBaseBody: normalized('Before'), editedBody: normalized('After') }
        const active = await saveContentExperiment(options, goalForSite)
        const editor = await seedUserWithRoles(contentHarness, ['editor'])
        const read = async (view = "") => {
            const request = event()
            request.node.req.url = '/api/content/experiment?path=' + path + '&locale=en&view=' + view
            request.node.req.headers.cookie = editor.setCookie?.split(';')[0]
            return experimentRead(request)
        }
        const savedChanges = [{ label: 'cover (1) › headline', before: 'Before', after: 'After' }]
        expect(await read("preview")).toMatchObject({ run: { experiment: active } })
        expect(await read()).toEqual({ experiment: active, savedChanges })
        await page('page-/saved-review', 'Edited after launch')
        const paused = await saveContentExperiment({ ...input(path), active: false, winner: 'B', rev: active.rev }, goalForSite)
        expect(await read("preview")).toEqual({ run: null })
        expect(await read()).toEqual({ experiment: paused, canArchive: true, savedChanges })
        expect(await resolveActiveContentExperiment(path, paused.locale, undefined, true)).toMatchObject({ experiment: { active: false, winner: 'B' } })
        const request = event()
        request.$fetch = vi.fn().mockResolvedValue({ site: { id: 'example', goals: [] } })
        const run = (await registry(request)).experiments.find(run => run.id === active.id)
        expect(run).toEqual(paused)
        expect(run).not.toHaveProperty('savedChanges')
        expect(run).not.toHaveProperty('bodies')
        const archived = await saveContentExperiment({ path, locale: 'en', active: false, archived: true, rev: paused.rev }, goalForSite)
        expect((await read()).experiment).toMatchObject({ archived: true, winner: 'B' })
        expect((await resolveActiveContentExperiment(path, 'en', undefined, true))?.experiment.id).toBe(archived.id)
        const legacy = await saveContentExperiment({ ...input(path), rev: archived.rev }, goalForSite)
        expect(await read()).toEqual({ experiment: legacy, archivedHistory: [archived] })

    })

    it.each(['A', 'B'] as const)('serves the chosen %s to all traffic until the editor releases it', async winner => {
        const path = '/winner-' + winner.toLowerCase()
        await page('page-' + path, 'Original', { path })
        const active = await saveContentExperiment({ ...input(path), baseBody: body('Original'), editedBody: body('Alternate') }, goalForSite)
        const excluded = event()
        excluded.node.req.url = '/api/content/experiment-delivery?path=' + path
        excluded.node.req.headers = { dnt: '1' }
        expect(await publicDelivery(excluded)).toEqual({ delivery: null })
        expect(excluded.node.res.getHeader('x-content-experiment-page')).toBeUndefined()
        const stopped = await saveContentExperiment({ path, locale: 'en', active: false, winner, rev: active.rev }, goalForSite)
        const request = event()
        request.node.req.url = '/api/content/experiment-delivery?path=' + path
        request.node.req.headers = { dnt: '1', 'user-agent': 'Googlebot' }
        expect(await publicDelivery(request)).toEqual({ delivery: {
            id: active.id, path, variant: winner, concluded: true, body: body(winner === 'A' ? 'Original' : 'Alternate'),
        } })
        expect(request.node.res.getHeader('set-cookie')).toBeUndefined()
        expect(request.node.res.getHeader('x-content-experiment-page')).toBeUndefined()
        await saveContentExperiment({ path, locale: 'en', active: false, usePublishedPage: true, rev: stopped.rev }, goalForSite)
        expect(await publicDelivery(request)).toEqual({ delivery: null })
        expect(request.node.res.getHeader('x-content-experiment-page')).toBe('untested')
        expect(request.node.res.getHeader('cache-control')).toBe('private, no-store')
        expect((await listContentExperiments()).find(run => run.id === stopped.id)).toMatchObject({ active: false, winner })
    })

    it('leaves component names, bindings and identifiers untouched, and rejects missing and ambiguous copy', () => {
        const original = { type: 'minimal' as const, value: [['old', { id: 'old', ':label': 'old' }, ['p', {}, 'old']]] }
        const copy = applyExperimentCopyChange(original, { from: 'old', to: 'new' })
        expect(copy.value).toEqual([['old', { id: 'old', ':label': 'old' }, ['p', {}, 'new']]])
        expect(original.value[0]?.[2]).toEqual(['p', {}, 'old'])
        expect(() => applyExperimentCopyChange(original, { from: 'absent', to: 'new' })).toThrow('not found')
        expect(() => applyExperimentCopyChange({ type: 'minimal', value: [...original.value, ...structuredClone(original.value)] }, { from: 'old', to: 'new' })).toThrow('multiple')
    })

    it('requires editor permissions on management and delegates analytics authorization to the site API', async () => {
        await expect(experimentRead(event())).rejects.toMatchObject({ statusCode: 404 })
        await expect(experimentWrite(event())).rejects.toMatchObject({ statusCode: 404 })
        const request = event()
        request.$fetch = vi.fn().mockRejectedValue({ statusCode: 404 })
        await expect(registry(request)).rejects.toMatchObject({ statusCode: 404 })
        request.$fetch = vi.fn().mockResolvedValue({ site: { id: 'example', goals: [goal] } })
        expect(await lookupExperimentGoal(request, 'signup')).toEqual({ siteId: 'example', goal })
        await expect(lookupExperimentGoal(request, 'bogus')).rejects.toMatchObject({ statusCode: 400 })
    })
})
