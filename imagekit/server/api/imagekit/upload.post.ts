import { createError, defineEventHandler, readMultipartFormData } from '#database/http'
import { assertImagekitSession } from '../../utils/assert-imagekit-session'
import { getImageKitService } from '#imagekit/utils/imagekit'
import { assertImageKitConfig } from '../../utils/imagekit-config'

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024 // 200MB ceiling for uploads

const normalizeFolderName = (value?: string | null): string | undefined => {
  if (!value) {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed ? trimmed.replace(/^\/+/, '') : undefined
}

export default defineEventHandler(async (event) => {
  await assertImagekitSession(event)
  const defaultFolder = normalizeFolderName(assertImageKitConfig().folder)

  const formData = await readMultipartFormData(event)

  if (!formData || formData.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'No file uploaded',
    })
  }

  const filePart = formData.find((part) => Boolean(part.filename && part.data))

  if (!filePart || !filePart.filename || !filePart.data) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid upload payload',
    })
  }

  const isAllowedType = !filePart.type || filePart.type.startsWith('image/') || filePart.type.startsWith('video/')

  if (!isAllowedType) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Only image or video uploads are supported',
    })
  }

  if (filePart.data.length > MAX_UPLOAD_BYTES) {
    throw createError({
      statusCode: 413,
      statusMessage: 'File exceeds maximum size (200MB)',
    })
  }

  const resolveTextField = (fieldName: string): string | undefined => {
    const entry = formData.find((part) => part.name === fieldName && !part.filename)
    if (!entry?.data) {
      return undefined
    }
    return entry.data.toString('utf-8') || undefined
  }

  const requestedFileName = resolveTextField('fileName')
  const requestedFolder = resolveTextField('folder')

  const safeFileName = (requestedFileName || filePart.filename).replace(/[^a-zA-Z0-9._-]/g, '_')
  const folder = normalizeFolderName(requestedFolder) ?? defaultFolder ?? 'content-editor'

  const result = await getImageKitService().uploadFile(filePart.data, safeFileName, folder)

  if (!result.success) {
    return {
      success: false,
      error: result.error,
    }
  }

  return {
    success: true,
    data: result.data,
  }
})
