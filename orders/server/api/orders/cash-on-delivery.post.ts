import { randomUUID } from 'node:crypto'
import { createError, defineEventHandler, readBody } from 'h3'
import { bulkDocs } from '#database/utils/couchdb'
import { buildCashOnDeliveryPurchase } from '../../utils/catalog'
import { getOrdersDatabaseName } from '../../utils/orders-database'
import { getOrdersProductsClient } from '../../utils/products-client'

export default defineEventHandler(async (event) => {
  const body = await readBody<{
    items?: Array<{ productId?: unknown; slug?: unknown; quantity?: unknown }>
    customer?: {
      name?: unknown
      phone?: unknown
      email?: unknown
    }
    deliveryAddress?: {
      addressLine1?: unknown
      addressLine2?: unknown
      city?: unknown
      county?: unknown
      postalCode?: unknown
      notes?: unknown
    }
  }>(event)

  if (!body || !Array.isArray(body.items)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid checkout payload.',
    })
  }

  const databaseName = getOrdersDatabaseName()
  const productsClient = getOrdersProductsClient()
  const products = await productsClient.listLegacyProducts('active')

  try {
    const result = buildCashOnDeliveryPurchase({
      products,
      items: body.items,
      customer: body.customer ?? {},
      deliveryAddress: body.deliveryAddress ?? {},
      idSuffix: randomUUID(),
    })

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString()
    const reservation = await productsClient.reserveStock({
      idempotencyKey: result.purchase._id,
      items: result.reservationItems,
      expiresAt,
    })

    try {
      await bulkDocs(databaseName, [result.purchase])
    } catch (error) {
      await productsClient.releaseStockReservation(
        reservation._id,
        'order-persistence-failed',
      )
      throw error
    }

    await productsClient.commitStockReservation(
      reservation._id,
      result.purchase._id,
    )

    return {
      success: true,
      order: result.purchase,
    }
  } catch (error: any) {
    throw createError({
      statusCode: 400,
      statusMessage: error?.message || 'Unable to create cash-on-delivery order.',
    })
  }
})
