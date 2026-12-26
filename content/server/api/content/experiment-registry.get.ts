import { defineEventHandler, setResponseHeader } from '#database/http'
import { listContentExperiments, requireContentExperimentsEnabled } from '../../utils/content-experiments'
import { readExperimentAnalyticsSite } from '../../utils/content-experiment-goals'

export default defineEventHandler(async event => {
    requireContentExperimentsEnabled()
    setResponseHeader(event, 'Cache-Control', 'private, no-store')
    const site = await readExperimentAnalyticsSite(event)
    const experiments = (await listContentExperiments()).filter(run => !run.siteId || run.siteId === site.id)
    return { experiments }
})
