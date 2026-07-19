import { createError, defineEventHandler, getRouterParam } from 'h3'
import {
  slugifyProductName,
  toPublicProduct,
} from '../../../utils/catalog'
import {
  getOrdersProductsClient,
  setProductsCompatibilityHeaders,
} from '../../../utils/products-client'

export default defineEventHandler(async (event) => {
  const slug = slugifyProductName(getRouterParam(event, 'slug'))
  setProductsCompatibilityHeaders(event, `/api/products/${slug}`)
  const product = await getOrdersProductsClient().getLegacyProductBySlug(slug)

  if (!product || product.status !== 'active') {
    throw createError({
      statusCode: 404,
      statusMessage: 'Product not found.',
    })
  }

  return {
    success: true,
    product: toPublicProduct(product),
    deprecation: { replacement: `/api/products/${slug}` },
  }
})
