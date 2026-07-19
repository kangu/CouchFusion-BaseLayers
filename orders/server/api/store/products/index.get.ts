import { defineEventHandler } from 'h3'
import { toPublicProduct } from '../../../utils/catalog'
import {
  getOrdersProductsClient,
  setProductsCompatibilityHeaders,
} from '../../../utils/products-client'

export default defineEventHandler(async (event) => {
  setProductsCompatibilityHeaders(event, '/api/products')
  const products = await getOrdersProductsClient().listLegacyProducts('active')

  return {
    success: true,
    products: products.map(toPublicProduct),
    total: products.length,
    deprecation: { replacement: '/api/products' },
  }
})
