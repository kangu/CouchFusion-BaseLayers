import { defineEventHandler, readBody } from 'h3'
import { assertOrdersAdminSession } from '../../../utils/auth'
import { type ProductInput } from '../../../utils/catalog'
import {
  getOrdersProductsClient,
  setProductsCompatibilityHeaders,
} from '../../../utils/products-client'

export default defineEventHandler(async (event) => {
  const session = await assertOrdersAdminSession(event)
  setProductsCompatibilityHeaders(event, '/api/admin/products')

  const body = await readBody<ProductInput>(event)
  const product = await getOrdersProductsClient().createLegacyProduct(
    body,
    session.userCtx.name ?? 'orders-admin',
  )

  return {
    success: true,
    product,
    deprecation: { replacement: '/api/admin/products' },
  }
})
