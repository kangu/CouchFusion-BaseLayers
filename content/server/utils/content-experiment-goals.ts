import { fetchInternal, createError, type H3Event } from '#database/http'
import type { ContentExperimentGoal } from '#content/types/content-experiment'

/** Use the installed site's authenticated read endpoint without a hard dependency on the analytics layer. */
export async function readExperimentAnalyticsSite(event: H3Event) {
    const response = await fetchInternal<{ site?: { id?: string; goals?: ContentExperimentGoal[] } }>(
        event, '/api/analytics/admin/site',
    )
    if (typeof response?.site?.id !== 'string' || !Array.isArray(response.site.goals)) {
        throw createError({ statusCode: 404, statusMessage: 'Analytics site unavailable' })
    }
    return { id: response.site.id, goals: response.site.goals }
}

export async function lookupExperimentGoal(event: H3Event, id: string) {
    const site = await readExperimentAnalyticsSite(event)
    const goal = site.goals.find(goal => goal.id === id)
    if (!goal || !['event', 'path'].includes(goal.type) || !goal.name || !goal.value) {
        throw createError({ statusCode: 400, statusMessage: 'Unknown analytics goal' })
    }
    return { siteId: site.id, goal: { id, name: goal.name, value: goal.value, type: goal.type } }
}
