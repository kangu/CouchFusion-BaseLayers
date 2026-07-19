import { describe, expect, it } from 'vitest'
import {
  buildCashOnDeliveryPurchase,
  normalizeProductInput,
  toPublicProduct,
} from '../server/utils/catalog'

describe('orders catalog helpers', () => {
  it('normalizes product input for storage', () => {
    const product = normalizeProductInput({
      name: ' Bratara Minunea Mustatilor ',
      slug: ' bratara-minunea-mustatilor ',
      description: 'Handmade bracelet',
      priceRon: '45',
      stock: '8',
      status: 'active',
      tags: ['cats', 'sparkly', 'cats'],
      image: '/products/bracelet.jpg',
      sortOrder: '2',
      featured: true,
    })

    expect(product).toMatchObject({
      _id: 'product:bratara-minunea-mustatilor',
      type: 'orders_product',
      name: 'Bratara Minunea Mustatilor',
      slug: 'bratara-minunea-mustatilor',
      priceRon: 45,
      currency: 'RON',
      stock: 8,
      status: 'active',
      tags: ['cats', 'sparkly'],
      image: '/products/bracelet.jpg',
      sortOrder: 2,
      featured: true,
    })
    expect(product.createdAt).toBeTruthy()
    expect(product.updatedAt).toBe(product.createdAt)
  })

  it('maps only public product fields for the storefront', () => {
    const product = normalizeProductInput({
      name: 'Rainbow Paw Necklace',
      description: 'Colorful necklace',
      priceRon: 55,
      stock: 6,
      status: 'active',
      tags: ['rainbow'],
      image: '/products/rainbow.jpg',
    })

    expect(toPublicProduct(product)).toEqual({
      id: product._id,
      slug: product.slug,
      name: 'Rainbow Paw Necklace',
      description: 'Colorful necklace',
      price: '55 RON',
      priceRon: 55,
      currency: 'RON',
      stock: 6,
      stockLabel: '6',
      status: 'active',
      image: '/products/rainbow.jpg',
      tags: ['rainbow'],
      ctaLabel: 'Add',
      ctaHref: '/products/1',
      imageImagekitTransforms: [],
      featured: false,
      sortOrder: 0,
    })
  })

  it('builds a cash-on-delivery purchase and returns SKU reservation items', () => {
    const bracelet = normalizeProductInput({
      name: 'Bracelet',
      description: 'Handmade',
      priceRon: 45,
      stock: 8,
      status: 'active',
    })
    const earrings = normalizeProductInput({
      name: 'Earrings',
      description: 'Handmade',
      priceRon: 35,
      stock: 12,
      status: 'active',
    })
    bracelet.skuId = 'product_sku:bracelet:default'
    bracelet.skuCode = 'BRACELET'
    earrings.skuId = 'product_sku:earrings:default'

    const result = buildCashOnDeliveryPurchase({
      products: [bracelet, earrings],
      items: [
        { productId: bracelet._id, quantity: 2 },
        { productId: earrings._id, quantity: 1 },
      ],
      customer: {
        name: 'Radu',
        phone: '0700000000',
        email: '',
      },
      deliveryAddress: {
        addressLine1: 'Strada Exemplu 1',
        city: 'Bucuresti',
      },
      now: '2026-05-30T10:00:00.000Z',
      idSuffix: 'abc123',
      orderId: 'order:idempotency:checkout-1',
    })

    expect(result.purchase).toMatchObject({
      _id: 'order:idempotency:checkout-1',
      type: 'purchase',
      status: 'pending_confirmation',
      payment: {
        method: 'cash_on_delivery',
        status: 'pending_collection',
      },
      totals: {
        subtotal: 125,
        shipping: 0,
        total: 125,
        currency: 'RON',
      },
    })
    expect(result.purchase.items).toHaveLength(2)
    expect(result.purchase.items[0]).toMatchObject({
      productId: bracelet._id,
      skuId: 'product_sku:bracelet:default',
      skuCode: 'BRACELET',
      unitPrice: 45,
      currency: 'RON',
    })
    expect(result.reservationItems).toEqual([
      { skuId: 'product_sku:bracelet:default', quantity: 2 },
      { skuId: 'product_sku:earrings:default', quantity: 1 },
    ])
  })
})
