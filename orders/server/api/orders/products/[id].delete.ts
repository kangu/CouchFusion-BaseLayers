import { createError, defineEventHandler, getRouterParam } from 'h3'
import { assertOrdersAdminSession } from '../../../utils/auth'
import {
  getOrdersProductsClient,
  setProductsCompatibilityHeaders,
} from '../../../utils/products-client'

export default defineEventHandler(async (event) => {
  const session = await assertOrdersAdminSession(event)
  setProductsCompatibilityHeaders(event, '/api/admin/products')

  const rawId = getRouterParam(event, 'id')
  const documentId = rawId ? decodeURIComponent(rawId) : ''

  if (!documentId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Product id is required.',
    })
  }

  const product = await getOrdersProductsClient().archiveLegacyProduct(
    documentId,
    session.userCtx.name ?? 'orders-admin',
  )
  if (!product) {
    throw createError({ statusCode: 404, statusMessage: 'Product not found.' })
  }

  return {
    success: true,
    product,
    deprecation: { replacement: `/api/admin/products/${encodeURIComponent(documentId)}` },
  }
})
