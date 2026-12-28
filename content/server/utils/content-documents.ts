import { createError } from '#database/http'
import { normalizePagePath } from '#content/utils/page'
import { findUnsafeHrefs } from '#content/utils/safe-href'
import type { ContentPageDocument } from '#content/types/content-page'
import {
    clonePlain,
    deriveStem,
    contentIdFromPath,
    ensureLayout,
    ensureMinimalBody,
    normalizePublicationState,
    normalizeSeoImage,
    normalizeSeoVideoFields
} from '#content/utils/page-documents'

export { contentIdFromPath } from '#content/utils/page-documents'

export const localeContentIdFromPath = (
    path: string,
    locale: string,
    defaultLocale: string,
): string => {
    const normalizedPath = normalizePagePath(path)
    const masterId = contentIdFromPath(normalizedPath)

    if (locale === defaultLocale) {
        return masterId
    }

    return `${masterId}::${locale}`
}

export interface StoredContentPageDocument extends ContentPageDocument {
    createdAt: string
    updatedAt: string
    type?: string
}

export const sanitiseIncomingDocument = (
    payload: any,
    options: { existing?: any; isCreate: boolean; documentId?: string }
): StoredContentPageDocument => {
    if (!payload || typeof payload !== 'object') {
        throw createError({
            statusCode: 400,
            statusMessage: 'Invalid payload: document is required'
        })
    }

    const existing = options.existing || {}
    const raw = clonePlain(payload)
    const now = new Date().toISOString()

    const normalizedPath = normalizePagePath(raw.path ?? existing.path ?? payload.path ?? '/')
    const id = options.documentId ?? raw._id ?? existing._id ?? contentIdFromPath(normalizedPath)
    const layout = raw.layout && typeof raw.layout === 'object' ? ensureLayout(raw.layout) : ensureLayout(existing.layout)
    const body = raw.body && typeof raw.body === 'object' ? ensureMinimalBody(raw.body) : (existing.body ? ensureMinimalBody(existing.body) : ensureMinimalBody(null))
    const unsafeHrefs = findUnsafeHrefs(body.value)
    if (unsafeHrefs.length > 0) {
        const first = unsafeHrefs[0]!
        throw createError({
            statusCode: 400,
            statusMessage: `Invalid URL in content at ${first.path || 'body'}`
        })
    }
    const seo = raw.seo && typeof raw.seo === 'object'
        ? {
            title: raw.seo.title ?? existing.seo?.title ?? raw.title ?? existing.title ?? 'Page title',
            description: raw.seo.description ?? existing.seo?.description ?? 'SEO description.',
            image: normalizeSeoImage(raw.seo.image ?? existing.seo?.image),
            // A save that sends `video` (even null, to clear it) owns the video fields; one that omits it keeps them.
            ...normalizeSeoVideoFields('video' in raw.seo ? raw.seo : existing.seo)
        }
        : existing.seo || {
            title: raw.title ?? existing.title ?? 'Page title',
            description: 'SEO description.',
            image: normalizeSeoImage(existing.seo?.image)
        }

    const meta = raw.meta && typeof raw.meta === 'object'
        ? clonePlain(raw.meta)
        : (existing.meta && typeof existing.meta === 'object' ? clonePlain(existing.meta) : {})

    return {
        _id: id,
        _rev: options.isCreate ? undefined : existing._rev,
        title: raw.title ?? existing.title ?? 'Page title',
        layout,
        body,
        path: normalizedPath,
        seo,
        stem: raw.stem ?? existing.stem ?? deriveStem(normalizedPath),
        meta,
        extension: raw.extension ?? existing.extension ?? 'md',
        navigation: typeof raw.navigation === 'boolean' ? raw.navigation : (typeof existing.navigation === 'boolean' ? existing.navigation : true),
        publicationState: normalizePublicationState(raw.publicationState ?? existing.publicationState),
        createdAt: options.isCreate ? now : existing.createdAt ?? now,
        updatedAt: now,
        type: 'page'
    }
}
