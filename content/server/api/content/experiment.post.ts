import { defineEventHandler, readBody, setResponseHeader } from '#database/http'
import { requireContentEditorSession } from '../../utils/auth'
import { saveContentExperiment, requireContentExperimentsEnabled } from '../../utils/content-experiments'
import { lookupExperimentGoal } from '../../utils/content-experiment-goals'

export default defineEventHandler(async event => {
    requireContentExperimentsEnabled()
    setResponseHeader(event, 'Cache-Control', 'private, no-store')
    await requireContentEditorSession(event)
    const input = await readBody<Record<string, unknown>>(event)
    return { experiment: await saveContentExperiment(input, id => lookupExperimentGoal(event, id)) }
})
