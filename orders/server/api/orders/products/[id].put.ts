import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { assertOrdersAdminSession } from '../../../utils/auth'
import { type ProductInput } from '../../../utils/catalog'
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

  const body = await readBody<ProductInput>(event)
  const product = await getOrdersProductsClient().updateLegacyProduct(
    documentId,
    body,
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
