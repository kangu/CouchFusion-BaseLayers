import { defineEventHandler, getQuery, setResponseHeader } from '#database/http'
import { requireContentEditorSession } from '../../utils/auth'
import { getContentExperimentForEditor, listContentExperiments, resolveActiveContentExperiment, requireContentExperimentsEnabled } from '../../utils/content-experiments'

export default defineEventHandler(async event => {
    requireContentExperimentsEnabled()
    setResponseHeader(event, 'Cache-Control', 'private, no-store')
    await requireContentEditorSession(event)
    const { path, locale, view } = getQuery(event)
    if (view === 'running') return { experiments: (await listContentExperiments()).filter(run => run.active) }
    if (view === 'preview' && typeof path === 'string' && typeof locale === 'string') {
        return { run: await resolveActiveContentExperiment(path, locale) }
    }
    return getContentExperimentForEditor(path, locale)
})
