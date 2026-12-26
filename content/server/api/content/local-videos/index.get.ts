import { defineEventHandler, getQuery } from '#database/http'
import { requireAuthRoleSession } from '../../../utils/auth'
import { listLocalVideos } from '../../../utils/local-videos'

/** Lists the local video store (`public/videos`), newest first; `?search=` filters by file name. Admin only. */
export default defineEventHandler(async (event) => {
    await requireAuthRoleSession(event)
    const { search } = getQuery(event)
    const videos = await listLocalVideos(typeof search === 'string' ? search : undefined)
    return { success: true, videos, total: videos.length }
})
