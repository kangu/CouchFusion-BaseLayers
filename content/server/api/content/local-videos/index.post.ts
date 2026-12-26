import { createError, defineEventHandler, readMultipartFormData } from '#database/http'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { requireAuthRoleSession } from '../../../utils/auth'
import {
    MAX_LOCAL_VIDEO_BYTES,
    buildUniqueVideoFileName,
    ensureVideosDir,
    localVideoType,
    sanitizeVideoFileName,
    toPublicVideoUrl,
    type LocalVideoEntry
} from '../../../utils/local-videos'

/**
 * Uploads one video (multipart field `file`) to the local store `public/videos` and returns its entry, whose
 * root-relative `url` the builder stores as the page's og:video. Admin session required.
 */
export default defineEventHandler(async (event) => {
    await requireAuthRoleSession(event)

    const form = await readMultipartFormData(event)
    const filePart = form?.find((part) => part.name === 'file' && part.filename)
    if (!filePart?.data || !filePart.filename) {
        throw createError({ statusCode: 400, statusMessage: 'File upload is required' })
    }

    const sanitized = sanitizeVideoFileName(filePart.filename)
    const type = localVideoType(sanitized)
    if (!type) {
        throw createError({ statusCode: 400, statusMessage: 'Unsupported video type (use .mp4, .m4v, .webm or .mov)' })
    }
    if (filePart.data.length > MAX_LOCAL_VIDEO_BYTES) {
        throw createError({ statusCode: 413, statusMessage: 'Video exceeds the local upload limit (50MB)' })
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
