import { defineEventHandler, readBody, createError } from '#database/http'
import { requireContentEditorSession } from '../../utils/auth'
import { saveLocalizedPageDocument } from '../../utils/content-pages-save'

export default defineEventHandler(async (event) => {
    await requireContentEditorSession(event)

    try {
        const body = await readBody<{ document: any; locale?: string }>(event)

        if (!body || typeof body.document !== 'object' || body.document === null) {
            throw createError({
                statusCode: 400,
                statusMessage: 'Invalid payload: document is required',
            })
        }

        const result = await saveLocalizedPageDocument(body, { isCreate: true })

        return {
            success: true,
            id: result.page._id,
            rev: result.page._rev,
            page: {
                ...result.page,
                localization: {
                    locale: result.locale,
                    defaultLocale: result.defaultLocale,
                    updatedAtByLocale: result.updatedAtByLocale,
                    hasLocaleDocument: result.hasLocaleDocument,
                    missingLocalizedCount: result.missingLocalizedCount,
                },
            },
        }
    } catch (error: any) {
        if (error?.statusCode) {
            throw error
        }

        console.error('Content pages POST error:', error)

        throw createError({
            statusCode: 500,
            statusMessage: 'Failed to create page',
        })
    }
})
