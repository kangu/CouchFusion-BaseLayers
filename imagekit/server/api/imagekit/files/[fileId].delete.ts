import { createError, defineEventHandler, getRouterParam } from '#database/http'
import { assertImagekitSession } from '../../../utils/assert-imagekit-session'
import { getImageKitService } from '#imagekit/utils/imagekit'

export default defineEventHandler(async (event) => {
  await assertImagekitSession(event)

  const fileId = getRouterParam(event, 'fileId')

  if (!fileId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'fileId is required',
    })
  }

  const result = await getImageKitService().deleteFile(fileId)

  if (!result.success) {
    return {
      success: false,
      error: result.error,
    }
  }

  return {
    success: true,
    data: true,
  }
})
