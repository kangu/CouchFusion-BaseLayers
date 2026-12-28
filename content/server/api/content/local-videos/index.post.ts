import { createError, defineEventHandler } from '#database/http'
import { readBoundedMultipartFormData } from '#database/http-multipart'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { requireContentEditorSession } from '../../../utils/auth'
import {
    MAX_LOCAL_VIDEO_BYTES,
    buildUniqueVideoFileName,
    ensureVideosDir,
    localVideoType,
    sanitizeVideoFileName,
    toPublicVideoUrl,
    videoContentMatchesExtension,
    type LocalVideoEntry
} from '../../../utils/local-videos'

const MULTIPART_OVERHEAD_BYTES = 64 * 1024

const videoTooLarge = () => createError({
    statusCode: 413,
    statusMessage: 'Video exceeds the local upload limit (50MB)'
})

/**
 * Uploads one video (multipart field `file`) to the local store `public/videos` and returns its entry, whose
 * root-relative `url` the builder stores as the page's og:video. Editor or admin session required.
 */
export default defineEventHandler(async (event) => {
    await requireContentEditorSession(event)

    const form = await readBoundedMultipartFormData(
        event,
        MAX_LOCAL_VIDEO_BYTES + MULTIPART_OVERHEAD_BYTES,
        videoTooLarge
    )
    const filePart = form.find((part) => part.name === 'file' && part.filename)
    if (!filePart?.data || !filePart.filename) {
        throw createError({ statusCode: 400, statusMessage: 'File upload is required' })
    }

    const sanitized = sanitizeVideoFileName(filePart.filename)
    const type = localVideoType(sanitized)
    if (!type) {
        throw createError({ statusCode: 400, statusMessage: 'Unsupported video type (use .mp4, .m4v, .webm or .mov)' })
    }
    if (filePart.data.length > MAX_LOCAL_VIDEO_BYTES) {
        throw videoTooLarge()
    }
    if (!videoContentMatchesExtension(sanitized, filePart.data)) {
        throw createError({ statusCode: 400, statusMessage: 'File content does not match the video type' })
    }

    const dir = await ensureVideosDir()
    const name = await buildUniqueVideoFileName(dir, sanitized)
    await fs.writeFile(join(dir, name), filePart.data)
    const stat = await fs.stat(join(dir, name))

    const video: LocalVideoEntry = {
        name,
        filePath: name,
        url: toPublicVideoUrl(name),
        type,
        size: stat.size,
        updatedAt: stat.mtime.toISOString()
    }
    return { success: true, video }
})
