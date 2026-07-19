import { defineEventHandler } from 'h3'
import { assertOrdersAdminSession } from '../../../utils/auth'
import {
  getOrdersProductsClient,
  setProductsCompatibilityHeaders,
} from '../../../utils/products-client'

export default defineEventHandler(async (event) => {
  await assertOrdersAdminSession(event)
  setProductsCompatibilityHeaders(event, '/api/admin/products')

  const products = await getOrdersProductsClient().listLegacyProducts()

  return {
    success: true,
    products,
    total: products.length,
    deprecation: { replacement: '/api/admin/products' },
  }
})
