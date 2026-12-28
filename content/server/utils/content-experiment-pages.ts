import { createError } from '#database/http'
import type { CouchDBDocument } from '#database/utils/couchdb'
import type { ContentPageDocument } from '#content/types/content-page'
import type { ContentExperiment } from '#content/types/content-experiment'
import type { ContentI18nConfig } from '#content/utils/i18n'
import { normalizePublicationState } from '#content/utils/page-documents'
import { parseContentPageRedirect } from '#content/utils/page-redirect'
import { parseContentRouteAccessPolicy } from '#content/utils/route-access'
import { buildLocalizedBodyForRead, getBodyValue, getLocaleDocumentId, readContentDocumentLocalizationMeta } from './content-i18n'

type Body = ContentPageDocument['body']

/** The old homepage used page-/ before the current page-/index convention. */
function pageIds(path: string, locale: string, defaultLocale: string) {
    const primary = getLocaleDocumentId(path, locale, { defaultLocale })
    if (path !== '/') return [primary]
    return [primary, locale === defaultLocale ? 'page-/' : 'page-/::' + locale]
}

export function experimentPageIds(path: string, locale: string, defaultLocale: string) {
    return [...new Set([...pageIds(path, defaultLocale, defaultLocale), ...pageIds(path, locale, defaultLocale)])]
}

export function eligibleExperimentPage(
    docs: Map<string, CouchDBDocument>, path: string, locale: string, config: ContentI18nConfig,
) {
    const find = (language: string) => pageIds(path, language, config.defaultLocale)
        .map(id => docs.get(id)).find(Boolean)
    const master = find(config.defaultLocale)
    const localized = locale === config.defaultLocale ? master : find(locale)
    for (const doc of [master, localized]) {
        if (!doc || normalizePublicationState(doc.publicationState) !== 'published' ||
            parseContentRouteAccessPolicy(doc.meta, path).status !== 'public' ||
            parseContentPageRedirect(doc.meta, path).status !== 'none' || doc.redirectTo) return null
    }
    if (!master || !localized) return null
    return { master, localized }
}

export function snapshotExperimentBody(
    page: NonNullable<ReturnType<typeof eligibleExperimentPage>>, config: ContentI18nConfig,
): Body {
    const value = getBodyValue(page.master)
    if (page.master._id === page.localized._id) return { type: 'minimal', value }
    const { fixedBodyPaths } = readContentDocumentLocalizationMeta(page.master, config)
    const merged = buildLocalizedBodyForRead(value, getBodyValue(page.localized), fixedBodyPaths)
    return { type: 'minimal', value: Array.isArray(merged) ? merged : [] }
}

/** Match rendered text nodes and literal copy props, excluding tag names, bindings, IDs and URLs. */
export function applyExperimentCopyChange(body: Body, change: NonNullable<ContentExperiment['copyChange']>): Body {
    const copy = structuredClone(body)
    const textProp = /(?:headline|heading|title|subtitle|text|label|caption|description|tagline|eyebrow|kicker|intro|copy)(?:Prefix|Suffix)?$/i
    let count = 0
    const replace = (value: unknown) => {
        if (value !== change.from) return value
        count++
        return change.to
    }
    const visit = (children: unknown[], start: number) => {
        for (let index = start; index < children.length; index++) {
            const node = children[index]
            if (!Array.isArray(node)) {
                children[index] = replace(node)
                continue
            }
            const props = node[1]
            const hasProps = props !== null && typeof props === 'object' && !Array.isArray(props)
            if (hasProps) {
                for (const key of Object.keys(props)) {
                    if (/^[a-z][a-zA-Z0-9-]*$/.test(key) && textProp.test(key)) props[key] = replace(props[key])
                }
            }
            visit(node, hasProps ? 2 : 1)
        }
    }
    visit(copy.value, 0)
    if (count !== 1) throw createError({
        statusCode: 400, statusMessage: count ? 'Copy matches multiple fields in B' : 'Copy was not found in B',
    })
    return copy
}
