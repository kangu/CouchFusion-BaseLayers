import { defineEventHandler, getQuery } from '#database/http'
import { requireContentEditorSession } from '../../../utils/auth'
import { listLocalVideos } from '../../../utils/local-videos'

/** Lists the local video store (`public/videos`), newest first; `?search=` filters by file name. Editor or admin session required. */
export default defineEventHandler(async (event) => {
    await requireContentEditorSession(event)
    const { search } = getQuery(event)
    const videos = await listLocalVideos(typeof search === 'string' ? search : undefined)
    return { success: true, videos, total: videos.length }
})
