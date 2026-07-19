import { createError } from 'h3'

export const resolveOrdersDatabaseName = (dbLoginPrefix: unknown): string => {
  if (typeof dbLoginPrefix !== 'string' || !dbLoginPrefix.trim()) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Server configuration error: dbLoginPrefix missing',
    })
  }

  return `${dbLoginPrefix}-orders`
}

export const getOrdersDatabaseName = (): string => {
  const runtimeConfig = useRuntimeConfig()
  return resolveOrdersDatabaseName(runtimeConfig.dbLoginPrefix)
}
