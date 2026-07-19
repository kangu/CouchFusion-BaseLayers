import type { ProductInventoryDocument } from '#products/app/types/products'
import { setHeader, type H3Event } from 'h3'
import type { ProductAggregate } from '#products/app/utils/commerce-documents'
import {
  createCatalogService,
  type SaveProductInput,
} from '#products/server/services/catalog-service'
import {
  createInventoryService,
  type ReserveStockRequest,
} from '#products/server/services/inventory-service'
import {
  normalizeProductInput,
  type OrdersProductDocument,
  type ProductInput,
  type ProductStatus,
} from './catalog'

const valueBySuffix = (
  values: Record<string, unknown>,
  suffix: string,
): unknown => values[Object.keys(values).find((key) => key.endsWith(`-${suffix}`)) ?? '']

const toStringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []

export const mapProductAggregateToLegacy = (
  aggregate: ProductAggregate,
  inventory: ProductInventoryDocument | null,
): OrdersProductDocument => {
  const { product, skus } = aggregate
  const defaultSku = skus.find((sku) => sku.isDefault) ?? skus[0]
  const imageValue = valueBySuffix(product.values, 'image')
  const image = imageValue && typeof imageValue === 'object'
    ? imageValue as { url?: unknown, transforms?: unknown }
    : null
  const legacyId = product.legacyAliases?.find((alias) => alias.startsWith('product:'))

  return {
    _id: legacyId ?? product._id,
    ...(product._rev ? { _rev: product._rev } : {}),
    ...(defaultSku ? { skuId: defaultSku._id } : {}),
    ...(defaultSku ? { skuCode: defaultSku.code } : {}),
    type: 'orders_product',
    name: product.name,
    slug: product.slug,
    description: String(valueBySuffix(product.values, 'description') ?? ''),
    priceRon: defaultSku?.price ?? 0,
    currency: 'RON',
    stock: inventory?.available ?? 0,
    status: product.status,
    tags: toStringList(valueBySuffix(product.values, 'tags')),
    image: typeof image?.url === 'string'
      ? image.url
      : '/placeholder.svg?height=400&width=400',
    imageImagekitTransforms: toStringList(image?.transforms),
    sortOrder: Number(valueBySuffix(product.values, 'sort-order') ?? 0),
    featured: Boolean(valueBySuffix(product.values, 'featured')),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  }
}

const legacyValues = (
  productTypeId: string,
  product: OrdersProductDocument,
): Record<string, unknown> => ({
  [`${productTypeId}-description`]: product.description,
  [`${productTypeId}-tags`]: [...product.tags],
  [`${productTypeId}-image`]: {
    url: product.image,
    transforms: [...product.imageImagekitTransforms],
  },
  [`${productTypeId}-sort-order`]: product.sortOrder,
  [`${productTypeId}-featured`]: product.featured,
})

const productInputId = (documentId: string): string =>
  documentId.startsWith('product:') ? documentId.slice('product:'.length) : documentId

const toSaveInput = (
  product: OrdersProductDocument,
  productTypeId: string,
  aggregate?: ProductAggregate | null,
): SaveProductInput => {
  const defaultSku = aggregate?.skus.find((sku) => sku.isDefault) ?? aggregate?.skus[0]
  return {
    id: productInputId(product._id),
    productTypeId,
    commerceMode: 'simple',
    name: product.name,
    slug: product.slug,
    status: product.status,
    categoryIds: aggregate?.product.categoryIds ?? [],
    values: legacyValues(productTypeId, product),
    simpleSku: {
      code: defaultSku?.code ?? product.slug.toUpperCase(),
      name: product.name,
      status: product.status,
      price: product.priceRon,
      currency: 'RON',
      values: defaultSku?.values ?? {},
    },
    skus: [],
  }
}

export const createOrdersProductsClient = (
  catalog = createCatalogService(),
  inventory = createInventoryService(),
  configuredProductTypeId?: string,
) => {
  const productTypeId = (): string => {
    const configured = configuredProductTypeId
      ?? (useRuntimeConfig().orders?.productsTypeId as string | undefined)
    if (!configured?.trim()) throw new Error('ORDERS_PRODUCTS_TYPE_ID_REQUIRED')
    return configured.trim()
  }

  const mapAggregate = async (aggregate: ProductAggregate) => {
    const sku = aggregate.skus.find((item) => item.isDefault) ?? aggregate.skus[0]
    const stock = sku ? await inventory.getInventory(sku._id) : null
    return mapProductAggregateToLegacy(aggregate, stock)
  }

  const listLegacyProducts = async (
    status?: ProductStatus,
  ): Promise<OrdersProductDocument[]> => {
    const products: OrdersProductDocument[] = []
    let cursor: string | undefined
    do {
      const page = await catalog.listProducts({ limit: 100, cursor, status })
      const aggregates = await Promise.all(
        page.items.map((product) => catalog.getProductAggregate(product._id)),
      )
      products.push(...await Promise.all(
        aggregates.filter((item): item is ProductAggregate => Boolean(item)).map(mapAggregate),
      ))
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    return products.sort((left, right) =>
      left.sortOrder - right.sortOrder || left.name.localeCompare(right.name),
    )
  }

  const getLegacyProduct = async (id: string): Promise<OrdersProductDocument | null> => {
    const aggregate = await catalog.getProductAggregate(id)
    return aggregate ? mapAggregate(aggregate) : null
  }

  const getLegacyProductBySlug = async (slug: string) =>
    (await listLegacyProducts('active')).find((product) => product.slug === slug) ?? null

  const saveLegacyProduct = async (
    input: ProductInput,
    actor: string,
    existingAggregate?: ProductAggregate | null,
  ): Promise<OrdersProductDocument> => {
    const existing = existingAggregate ? await mapAggregate(existingAggregate) : null
    const normalizedInput = normalizeProductInput(input, existing)
    const normalized = existing
      ? {
          ...normalizedInput,
          _id: existingAggregate!.product._id,
          ...(existing._rev ? { _rev: existing._rev } : {}),
          createdAt: existing.createdAt,
        }
      : normalizedInput
    if (existing && normalized.slug !== existing.slug) {
      throw new Error('PRODUCT_SLUG_IMMUTABLE')
    }
    const typeId = existingAggregate?.product.productTypeId ?? productTypeId()
    const saved = await catalog.saveProduct(
      toSaveInput(normalized, typeId, existingAggregate),
      existingAggregate?.product._rev,
      actor,
    )
    const sku = saved.skus.find((item) => item.isDefault) ?? saved.skus[0]
    if (!sku) throw new Error('DEFAULT_PRODUCT_SKU_REQUIRED')
    const currentInventory = await inventory.getInventory(sku._id)
    const stock = await inventory.setInventory(
      sku._id,
      normalized.stock,
      currentInventory?._rev,
    )
    return mapProductAggregateToLegacy(saved, stock)
  }

  return {
    associateStockReservation: inventory.associateStockReservation,
    archiveLegacyProduct: async (id: string, actor: string) => {
      const aggregate = await catalog.getProductAggregate(id)
      if (!aggregate) return null
      return mapAggregate(await catalog.archiveProduct(id, aggregate.product._rev ?? '', actor))
    },
    commitStockReservation: inventory.commitStockReservation,
    createLegacyProduct: (input: ProductInput, actor: string) =>
      saveLegacyProduct(input, actor),
    getLegacyProduct,
    getLegacyProductBySlug,
    listLegacyProducts,
    releaseStockReservation: inventory.releaseStockReservation,
    reserveStock: (request: ReserveStockRequest) => inventory.reserveStock(request),
    updateLegacyProduct: async (id: string, input: ProductInput, actor: string) => {
      const aggregate = await catalog.getProductAggregate(id)
      if (!aggregate) return null
      return saveLegacyProduct(input, actor, aggregate)
    },
  }
}

export const getOrdersProductsClient = () => createOrdersProductsClient()

export const setProductsCompatibilityHeaders = (
  event: H3Event,
  replacement: string,
) => {
  setHeader(event, 'Deprecation', 'true')
  setHeader(event, 'Link', `<${replacement}>; rel="successor-version"`)
}
