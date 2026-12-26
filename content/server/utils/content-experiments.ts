import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { useRuntimeConfig, createError } from '#database/http'
import { deleteDocument, getAllDocs, putDocument, type CouchDBDocument } from '#database/utils/couchdb'
import { diffExperimentBodies } from '#content/utils/experiment-body-diff'
import type { ContentExperiment, ContentExperimentGoal } from '#content/types/content-experiment'
import type { ContentPageDocument } from '#content/types/content-page'
import { normalizeLocaleCode, resolveContentLocalePath, type ContentI18nConfig } from '#content/utils/i18n'
import { normalizeContentRoutePath } from '#content/utils/route-access'
import { getEffectiveContentI18nConfig } from './content-i18n-settings'
import { getContentDatabaseName } from './database'
import { validateMinimarkBody } from './minimark-validation'
import { applyExperimentCopyChange, eligibleExperimentPage, experimentPageIds, snapshotExperimentBody } from './content-experiment-pages'

type Configuration = Omit<ContentExperiment, 'rev'> & { variantSource?: 'edited-body' }
type Bodies = Record<'A' | 'B', ContentPageDocument['body']>
type GoalLookup = (id: string) => Promise<{ siteId: string; goal: ContentExperimentGoal }>
interface Slot extends CouchDBDocument {
    type: 'content-experiment-slot'
    current: Configuration
    launched: boolean
    history: ContentExperiment[]
}
const slotPrefix = 'content-experiment-slot:'
const slotId = (path: string, locale: string) => slotPrefix + locale + ':' + path
const snapshotId = (id: string) => 'content-experiment-snapshot:' + id
const conflict = () => createError({ statusCode: 409, statusMessage: 'Experiment changed. Reload before saving.' })
const invalid = (message: string) => createError({ statusCode: 400, statusMessage: message })
const unavailable = () => createError({ statusCode: 503, statusMessage: 'Content experiment storage unavailable' })

async function readDocuments(keys: string[]) {
    const result = await getAllDocs(getContentDatabaseName(), { keys: [...new Set(keys)], include_docs: true })
    if (!result) throw unavailable()
    const docs = new Map<string, CouchDBDocument>()
    for (const row of result.rows) if (row.doc) docs.set(row.doc._id, row.doc)
    return docs
}

/** Opt-in applies to the editor endpoints as well as the workbench menu. */
export function requireContentExperimentsEnabled() {
    if (useRuntimeConfig().public?.content?.experiments?.enabled !== true) {
        throw createError({ statusCode: 404, statusMessage: 'Not found' })
    }
}

function readSlot(doc: CouchDBDocument | undefined): Slot | null {
    if (!doc) return null
    if (doc.type !== 'content-experiment-slot' || !doc._rev || !doc.current) throw unavailable()
    return doc as Slot
}

const summary = (slot: Slot): Configuration & { rev: string } => ({ ...slot.current, rev: slot._rev! })

function resolveTarget(path: unknown, locale: unknown, config: ContentI18nConfig) {
    const normalized = normalizeContentRoutePath(path)
    if (!normalized || normalized.includes('::') || /[\\\u0000-\u001f]/.test(normalized)) throw invalid('Invalid content page path')
    const resolved = resolveContentLocalePath(normalized, config)
    const language = locale == null ? resolved.locale : normalizeLocaleCode(locale)
    if (!language || !config.locales.includes(language) || (resolved.hasLocalePrefix && language !== resolved.locale)) {
        throw invalid('Invalid page locale')
    }
    return { path: resolved.basePath, locale: language }
}

function requiredText(value: unknown, label: string, limit: number) {
    if (typeof value !== 'string' || !value.trim() || value.length > limit) throw invalid('Invalid ' + label)
    return value
}

function reviewedBody(raw: unknown, label: string): ContentPageDocument['body'] {
    const body = raw as Partial<ContentPageDocument['body']> | null
    if (body?.type !== 'minimal' || !Array.isArray(body.value)) throw invalid('Invalid ' + label)
    const error = validateMinimarkBody(body.value)
    if (error) throw invalid('Invalid ' + label + '. ' + error)
    return { type: 'minimal', value: body.value }
}

function pageKeys(experiment: Configuration, config: ContentI18nConfig) {
    return [experiment.path, experiment.variantPath].flatMap(path => experimentPageIds(path, experiment.locale, config.defaultLocale))
}

async function getExperimentSlot(path: unknown, locale: unknown) {
    const { effective } = await getEffectiveContentI18nConfig()
    const target = resolveTarget(path, locale, effective)
    const key = slotId(target.path, target.locale)
    return readSlot((await readDocuments([key])).get(key))
}

export async function getContentExperiment(path: unknown, locale: unknown) {
    const slot = await getExperimentSlot(path, locale)
    return slot ? summary(slot) : null
}

/** An editor may review the saved changes after enrollment stops. Reports only read slot metadata. */
export async function getContentExperimentForEditor(path: unknown, locale: unknown) {
    const slot = await getExperimentSlot(path, locale)
    const experiment = slot ? summary(slot) : null
    const history = slot?.history.filter(run => run.archived) ?? []
    const result = { experiment, ...(history.length ? { archivedHistory: history } : {}),
        ...(slot?.launched && !experiment?.active ? { canArchive: true } : {}) }
    if (!experiment || experiment.variantPath !== experiment.path || experiment.copyChange) return result
    const id = snapshotId(experiment.id)
    const snapshot = (await readDocuments([id])).get(id)
    if (experiment.variantSource === 'edited-body') {
        if (snapshot?.type !== 'content-experiment-snapshot' || !Array.isArray(snapshot.savedChanges)) throw unavailable()
        return { ...result, savedChanges: snapshot.savedChanges as ReturnType<typeof diffExperimentBodies> }
    }
    // Older same-page launches only had different frozen bodies when an editor supplied B.
    if (snapshot?.bodies?.A && snapshot.bodies.B && !isDeepStrictEqual(snapshot.bodies.A, snapshot.bodies.B)) {
        return { ...result, savedChanges: diffExperimentBodies(snapshot.bodies.A, snapshot.bodies.B) }
    }
    return result
}

export async function saveContentExperiment(input: Record<string, unknown>, lookupGoal: GoalLookup): Promise<ContentExperiment> {
    if (!input || typeof input.active !== 'boolean') throw invalid('Experiment active flag is required')
    const { effective } = await getEffectiveContentI18nConfig()
    const target = resolveTarget(input.path, input.locale, effective)
    const key = slotId(target.path, target.locale)
    const slot = readSlot((await readDocuments([key])).get(key))
    if (slot?._rev !== (input.rev ?? undefined)) throw conflict()

    const edited = 'editedBody' in input || 'baseBody' in input || 'reviewBaseBody' in input
    if (edited && (!input.active || input.copyChange != null)) throw invalid('Edited bodies require a direct launch without a text replacement')
    if (input.replaceActive === true && (!edited || !slot?.current.active)) throw invalid('Replacement requires an edited body and a running experiment')
    const reviewed = edited ? {
        base: reviewedBody(input.baseBody, 'base body'),
        variant: reviewedBody(input.editedBody, 'edited body'),
        baseline: input.reviewBaseBody === undefined ? null : reviewedBody(input.reviewBaseBody, 'review baseline'),
    } : null

    let current: Configuration
    let launched = slot?.launched ?? false
    let history = slot?.history ?? []
    let createdSnapshot: { id: string; rev: string } | undefined
    if ('archived' in input) {
        if (typeof input.archived !== 'boolean' || input.active || edited || !slot?.launched || slot.current.active) throw invalid('Only a stopped test can be archived')
        current = { ...slot.current, archived: input.archived }
    } else if (input.usePublishedPage === true) {
        if (input.active || edited || !slot?.current.winner || slot.current.active) throw invalid('Only a stopped test can return traffic to the published page')
        current = { ...slot.current, usePublishedPage: true }
    } else if (slot?.current.active && input.replaceActive !== true) {
        if (input.active) throw invalid('Stop the active experiment before editing it')
        if (input.winner !== 'A' && input.winner !== 'B') throw invalid('Choose A or B for all traffic before stopping the test')
        current = { ...slot.current, active: false, winner: input.winner }
    } else {
        if (slot?.current.winner && !slot.current.usePublishedPage && !input.active) {
            throw invalid('Return traffic to the published page before saving an inactive configuration')
        }
        const variantPath = resolveTarget(input.variantPath, target.locale, effective).path
        if (reviewed && target.path !== variantPath) throw invalid('Edited bodies must target the current page')
        const name = requiredText(input.name, 'experiment name', 200).trim()
        const goalId = input.goalId == null || input.goalId === '' ? null : requiredText(input.goalId, 'goal', 256).trim()
        const experiment: Configuration = {
            id: !input.active && slot && !slot.launched ? slot.current.id : randomUUID(),
            ...target, variantPath, name, goalId, active: input.active,
        }
        if (reviewed) experiment.variantSource = 'edited-body'
        if (input.copyChange != null) {
            const change = input.copyChange as Record<string, unknown>
            experiment.copyChange = {
                from: requiredText(change.from, 'original text', 8192),
                to: requiredText(change.to, 'replacement text', 8192),
            }
        }
        if (slot?.launched) history = [...history, { ...summary(slot), active: false }]
        current = experiment
        launched = input.active

        if (input.active) {
            const docs = await readDocuments(pageKeys(experiment, effective))
            const a = eligibleExperimentPage(docs, target.path, target.locale, effective)
            const b = eligibleExperimentPage(docs, variantPath, target.locale, effective)
            if (!a || !b) throw invalid('Both pages must be published, public, and available in this locale without redirects')
            const control = snapshotExperimentBody(a, effective)
            if (reviewed && !isDeepStrictEqual(control, reviewed.base)) {
                throw createError({
                    statusCode: 409,
                    statusMessage: 'Published content changed. Reload and review your changes.',
                    data: { code: 'stale_base_body' },
                })
            }
            if (reviewed && isDeepStrictEqual(control, reviewed.variant)) throw invalid('No body changes to save as variant B')
            // The builder can normalize a saved document on load (for example, inserting section IDs).
            // This baseline describes the editor's review; A always comes from the published document.
            const savedChanges = reviewed ? diffExperimentBodies(reviewed.baseline ?? control, reviewed.variant) : undefined
            if (savedChanges?.length === 0) throw invalid('No body changes to save as variant B')
            if (goalId) Object.assign(experiment, await lookupGoal(goalId))
            const sourceB = reviewed?.variant ?? snapshotExperimentBody(b, effective)
            const bodies: Bodies = {
                A: control,
                B: experiment.copyChange ? applyExperimentCopyChange(sourceB, experiment.copyChange) : sourceB,
            }
            // Write immutable bodies first. Only the revision-checked slot makes them deliverable.
            const id = snapshotId(experiment.id)
            const saved = await putDocument(getContentDatabaseName(), {
                _id: id, type: 'content-experiment-snapshot', variantSource: experiment.variantSource, bodies, savedChanges,
            })
            if (!saved.rev) throw unavailable()
            createdSnapshot = { id, rev: saved.rev }
        }
    }
    const next: Slot = { _id: key, _rev: slot?._rev, type: 'content-experiment-slot', current, launched, history }
    try {
        const saved = await putDocument(getContentDatabaseName(), next)
        if (!saved.rev) throw unavailable()
        return { ...next.current, rev: saved.rev }
    } catch (error) {
        if (error instanceof Error && /\bconflict\b/i.test(error.message)) {
            if (createdSnapshot) {
                await deleteDocument(getContentDatabaseName(), createdSnapshot.id, createdSnapshot.rev)
                    .catch(() => { /* Unreferenced snapshots are never listed or delivered. */ })
            }
            throw conflict()
        }
        throw error
    }
}

export async function resolveActiveContentExperiment(basePath: string, locale: string, config?: ContentI18nConfig, includeWinner = false) {
    return (await resolveExperimentDelivery(basePath, locale, config, includeWinner)) ?? null
}

/** Undefined means ordinary routing. Null means a configured run could not be served safely. */
export async function resolveExperimentDelivery(basePath: string, locale: string, config?: ContentI18nConfig, includeWinner = false) {
    const key = slotId(basePath, locale)
    const slot = readSlot((await readDocuments([key])).get(key))
    if (!slot || (!slot.current.active && !(includeWinner && slot.current.winner && !slot.current.usePublishedPage))) return undefined
    const experiment = summary(slot)
    const effective = config ?? (await getEffectiveContentI18nConfig()).effective
    if (!effective.locales.includes(locale)) return null
    const id = snapshotId(experiment.id)
    const docs = await readDocuments([key, id, ...pageKeys(experiment, effective)])
    if (docs.get(key)?._rev !== slot._rev) return null
    if (!(experiment.winner === 'A' ? [basePath] : [basePath, experiment.variantPath]).every(path => eligibleExperimentPage(docs, path, locale, effective))) return null
    const snapshot = docs.get(id)
    if (snapshot?.type !== 'content-experiment-snapshot') return null
    return { experiment, bodies: snapshot.bodies as Bodies }
}

export async function listContentExperiments(): Promise<ContentExperiment[]> {
    const result = await getAllDocs(getContentDatabaseName(), {
        startkey: slotPrefix, endkey: slotPrefix + '\ufff0', include_docs: true,
    })
    if (!result) throw unavailable()
    return result.rows.flatMap(row => {
        const slot = readSlot(row.doc)
        if (!slot) return []
        return slot.launched ? [...slot.history, summary(slot)] : slot.history
    })
}
