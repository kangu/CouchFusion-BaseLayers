import { normalizePagePath } from '#content/utils/page'
import type { MinimalContentDocument } from '#content/app/utils/contentBuilder'
import { CONTENT_PAGE_PUBLICATION_STATES, type ContentPageDocument, type ContentPagePublicationState } from '#content/types/content-page'

export const clonePlain = <T>(value: T): T => {
    if (value === undefined || value === null) {
        return value
    }
    if (typeof structuredClone === 'function') {
        try {
            return structuredClone(value)
        } catch {}
    }
    try {
        return JSON.parse(JSON.stringify(value))
    } catch {
        return value
    }
}

export const deriveStem = (path: string): string => {
    const normalized = normalizePagePath(path)
    const trimmed = normalized.replace(/^\//, '')
    if (!trimmed) {
        return 'index'
    }
    const segments = trimmed.split('/')
    return segments[segments.length - 1] || 'index'
}

const isAbsoluteUrl = (value: string): boolean => /^https?:\/\//i.test(value)

export const normalizeSeoImage = (value: any): string | null => {
    if (typeof value !== 'string') {
        return null
    }
    const trimmed = value.trim()
    if (!trimmed) {
        return null
    }
    return isAbsoluteUrl(trimmed) ? trimmed : null
}

/** Same-origin path such as `/videos/clip.mp4` (not protocol-relative `//host/...`). */
const isRootRelativePath = (value: string): boolean => /^\/(?!\/)/.test(value)

/**
 * og:video URL: an absolute http(s) URL, or a root-relative path (local uploads), which the head composable
 * resolves against the site origin. Anything else is dropped.
 */
export const normalizeSeoVideo = (value: any): string | null => {
    if (typeof value !== 'string') {
        return null
    }
    const trimmed = value.trim()
    if (!trimmed) {
        return null
    }
    return isAbsoluteUrl(trimmed) || isRootRelativePath(trimmed) ? trimmed : null
}

/** A positive pixel dimension (number or numeric string) up to 16384, else null. */
export const normalizeSeoVideoDimension = (value: any): number | null => {
    const numeric = typeof value === 'string' && value.trim() ? Number(value) : value
    return typeof numeric === 'number' && Number.isInteger(numeric) && numeric > 0 && numeric <= 16384 ? numeric : null
}

/** A `video/*` MIME type, lower-cased, else null. */
export const normalizeSeoVideoType = (value: any): string | null => {
    if (typeof value !== 'string') {
        return null
    }
    const trimmed = value.trim().toLowerCase()
    return /^video\/[a-z0-9.+-]+$/.test(trimmed) ? trimmed : null
}

export interface SeoVideoFields {
    video: string | null
    videoWidth: number | null
    videoHeight: number | null
    videoType: string | null
}

/**
 * The og:video fields of a stored `seo` object. Size and type only survive next to a valid video URL, so
 * clearing the video clears its metadata too.
 */
export const normalizeSeoVideoFields = (seo: any): SeoVideoFields => {
    const video = normalizeSeoVideo(seo?.video)
    if (!video) {
        return { video: null, videoWidth: null, videoHeight: null, videoType: null }
    }
    return {
        video,
        videoWidth: normalizeSeoVideoDimension(seo?.videoWidth),
        videoHeight: normalizeSeoVideoDimension(seo?.videoHeight),
        videoType: normalizeSeoVideoType(seo?.videoType)
    }
}

export const isPublicationState = (value: unknown): value is ContentPagePublicationState =>
    CONTENT_PAGE_PUBLICATION_STATES.some(state => value === state)

// Legacy pages predate publicationState and are public by default.
export const normalizePublicationState = (value: unknown): ContentPagePublicationState =>
    isPublicationState(value) ? value : 'published'

export const contentIdFromPath = (path: string): string => {
    const normalized = normalizePagePath(path)
    const trimmed = normalized.replace(/^\//, '')
    const segment = trimmed || 'index'
    return `page-/${segment}`
}

export const ensureMinimalBody = (value: any): MinimalContentDocument['body'] => {
    if (value && typeof value === 'object' && value.type === 'minimal' && Array.isArray(value.value)) {
        return {
            type: 'minimal',
            value: clonePlain(value.value)
        }
    }
    return {
        type: 'minimal',
        value: []
    }
}

export const ensureLayout = (value: any): ContentPageDocument['layout'] => {
    if (value && typeof value === 'object') {
        return clonePlain(value as Record<string, any>)
    }
    return { spacing: 'none' }
}

export const minimalToContentDocument = (doc: MinimalContentDocument): ContentPageDocument => {
    const normalizedPath = normalizePagePath(doc.path ?? '/')
    return {
        _id: /*doc.id ?? */contentIdFromPath(normalizedPath),
        title: doc.title ?? 'Page title',
        layout: ensureLayout(doc.layout),
        body: ensureMinimalBody(doc.body),
        path: normalizedPath,
        seo: {
            title: doc.seo?.title ?? doc.title ?? 'Page title',
            description: doc.seo?.description ?? 'SEO description.',
            image: normalizeSeoImage(doc.seo?.image),
            ...normalizeSeoVideoFields(doc.seo)
        },
        stem: doc.stem ?? deriveStem(normalizedPath),
        meta: doc.meta ? clonePlain(doc.meta) : {},
        extension: doc.extension ?? 'md',
        navigation: typeof doc.navigation === 'boolean' ? doc.navigation : true,
        publicationState: normalizePublicationState(doc.publicationState),
        createdAt: doc.createdAt ?? null,
        updatedAt: doc.updatedAt ?? null
    }
}

const normalizeSpacing = (value: string | null | undefined) =>
    value === 'none' || value === 'tight' || value === 'cozy' || value === 'roomy' ? value : undefined

export const contentToMinimalDocument = (doc: ContentPageDocument): MinimalContentDocument => {
    return {
        id: /*doc._id ?? */contentIdFromPath(doc.path),
        title: doc.title ?? 'Page title',
        layout: doc.layout ? {
            ...clonePlain(doc.layout),
            spacing: normalizeSpacing(doc.layout.spacing),
        } : undefined,
        body: {
            type: 'minimal',
            value: clonePlain(doc.body?.value ?? [])
        },
        extension: doc.extension ?? 'md',
        meta: doc.meta ? clonePlain(doc.meta) : {},
        navigation: typeof doc.navigation === 'boolean' ? doc.navigation : true,
        publicationState: normalizePublicationState(doc.publicationState),
        path: doc.path,
        seo: {
            title: doc.seo?.title ?? doc.title ?? 'Page title',
            description: doc.seo?.description ?? 'SEO description.',
            image: normalizeSeoImage(doc.seo?.image),
            ...normalizeSeoVideoFields(doc.seo)
        },
        stem: doc.stem ?? deriveStem(doc.path)
    }
}
