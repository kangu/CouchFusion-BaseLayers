import { promises as fs } from 'node:fs'
import { basename, extname, join, parse } from 'node:path'
import { videoSignatureMatchesExtension } from './media-signatures'

/**
 * Local video store for the builder's og:video field: files under `<app>/public/videos`, served as
 * `/videos/<name>`. Mirrors `local-images.ts`, with video extensions and a size ceiling suited to share clips.
 */

const VIDEO_TYPES: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime'
}

const VIDEOS_SUBDIR = 'videos'

/** Largest local upload. Share clips should be far smaller (a few MB at most). */
export const MAX_LOCAL_VIDEO_BYTES = 50 * 1024 * 1024

export const getPublicVideosDir = () => join(process.cwd(), 'public', VIDEOS_SUBDIR)

export const ensureVideosDir = async () => {
    const dir = getPublicVideosDir()
    await fs.mkdir(dir, { recursive: true })
    return dir
}

/** File name reduced to `[a-zA-Z0-9.\-_]`. */
export const sanitizeVideoFileName = (input: string) => {
    const name = basename(input).replace(/[^a-zA-Z0-9.\-_]/g, '_')
    return name.length ? name : `video-${Date.now()}.mp4`
}

/** MIME type for an allowed video file name, or null when the extension is not a supported video. */
export const localVideoType = (fileName: string): string | null => VIDEO_TYPES[extname(fileName).toLowerCase()] ?? null

/** True when the upload bytes match the format implied by the video extension. */
export const videoContentMatchesExtension = (fileName: string, data: Buffer) => {
    return videoSignatureMatchesExtension(fileName, data)
}

export const toPublicVideoUrl = (relativePath: string) => {
    const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '')
    return `/${VIDEOS_SUBDIR}/${normalized}`
}

const fileExists = async (path: string) => {
    try {
        await fs.access(path)
        return true
    } catch {
        return false
    }
}

/** A name in `directory` that does not overwrite an existing file (`clip.mp4`, `clip-1.mp4`, …). */
export const buildUniqueVideoFileName = async (directory: string, sanitizedName: string) => {
    const { name, ext } = parse(sanitizedName)
    let candidate = sanitizedName
    let counter = 1
    while (await fileExists(join(directory, candidate))) {
        candidate = `${name}-${counter}${ext}`
        counter += 1
    }
    return candidate
}

export type LocalVideoEntry = {
    name: string
    filePath: string
    url: string
    type: string
    size: number
    updatedAt: string
}

/** Videos in the local store (top level only), newest first, optionally filtered by name. */
export const listLocalVideos = async (search?: string): Promise<LocalVideoEntry[]> => {
    const dir = await ensureVideosDir()
    const lowered = search?.trim().toLowerCase() ?? ''
    const entries = await fs.readdir(dir, { withFileTypes: true })
    const results: LocalVideoEntry[] = []
    for (const entry of entries) {
        const type = entry.isFile() && !entry.name.startsWith('.') ? localVideoType(entry.name) : null
        if (!type || (lowered && !entry.name.toLowerCase().includes(lowered))) {
            continue
        }
        const stat = await fs.stat(join(dir, entry.name))
        results.push({
            name: entry.name,
            filePath: entry.name,
            url: toPublicVideoUrl(entry.name),
            type,
            size: stat.size,
            updatedAt: stat.mtime.toISOString()
        })
    }
    return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}
