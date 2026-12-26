import { useRuntimeConfig, defineEventHandler, getQuery, getRequestHeader, getRequestProtocol, setCookie, setResponseHeader } from '#database/http'
import { resolveExperimentDelivery } from '#content/server/utils/content-experiments'
import { getEffectiveContentI18nConfig } from '#content/server/utils/content-i18n-settings'
import { resolveContentLocalePath } from '#content/utils/i18n'
import { resolveEngineConfig } from '#analytics/server/engine/config'
import { ensureAppSite } from '#analytics/server/engine/sites'
import { isBot } from '#analytics/server/engine/ua'
import { ipMatchesCidrs, resolveClient } from '#analytics/server/engine/net'
import { createExclusionMatcher } from '#analytics/server/engine/exclusions'
import { assignmentLifetime, experimentCookiePrefix, maxExperimentAssignments, experimentSecret, issueExperimentAssignment, readExperimentAssignments } from '#analytics/server/engine/experiment-cookie'

/** Resolve a private delivery body after public route and analytics eligibility checks. */
export default defineEventHandler(async event => {
    setResponseHeader(event, 'Cache-Control', 'private, no-store')
    const { path } = getQuery(event)
    const canonical = { delivery: null }
    if (!useRuntimeConfig(event).public.content.experiments?.enabled ||
        typeof path !== 'string' || !/^\/(?!\/)/.test(path) || /[?#]/.test(path) ||
        path.length > 1024) return canonical
    const { effective } = await getEffectiveContentI18nConfig()
    const { basePath, locale } = resolveContentLocalePath(path, effective)
    const run = await resolveExperimentDelivery(basePath, locale, effective, true)
    if (run === undefined) setResponseHeader(event, 'X-Content-Experiment-Page', 'untested')
    if (!run) return canonical
    const winner = run.experiment.winner
    if (winner && !run.experiment.active) return { delivery: { id: run.experiment.id, path, variant: winner, body: run.bodies[winner], concluded: true } }
    if (isBot(getRequestHeader(event, 'user-agent')) ||
        getRequestHeader(event, 'dnt') === '1' || getRequestHeader(event, 'sec-gpc') === '1' ||
        /prefetch|prerender/i.test([getRequestHeader(event, 'purpose'), getRequestHeader(event, 'sec-purpose')].join(' '))) return canonical
    const config = await resolveEngineConfig()
    if (!config.loaded || ipMatchesCidrs(resolveClient(event, config.trustHeaders).ip, config.ignoreIps)) return canonical
    const site = await ensureAppSite(config)
    if ((run.experiment.siteId && run.experiment.siteId !== site.id) || !site.enabled || createExclusionMatcher(site.excludedPaths)(path)) return canonical
    const secret = await experimentSecret(event)
    if (!secret) return canonical
    const id = run.experiment.id
    const assignments = readExperimentAssignments(getRequestHeader(event, 'cookie') || '', secret)
    let variant = assignments.find(entry => entry.id === id)?.variant
    if (!variant) {
        if (assignments.length >= maxExperimentAssignments) return canonical
        const assignment = issueExperimentAssignment(id, secret)
        variant = assignment.variant
        setCookie(event, experimentCookiePrefix + id, assignment.value, {
            path: '/', httpOnly: true, sameSite: 'lax', maxAge: assignmentLifetime,
            secure: getRequestProtocol(event) === 'https'
        })
    }
    return { delivery: { id, variant, path, body: run.bodies[variant] } }
})
