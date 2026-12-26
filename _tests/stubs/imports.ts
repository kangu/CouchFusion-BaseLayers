export const useRoute = () => {
  const resolver = (globalThis as any).useRoute
  if (typeof resolver === 'function') {
    return resolver()
  }

  return { path: '/' }
}

export const useAppConfig = () => (globalThis as any).useAppConfig?.() ?? {}

export const useRuntimeConfig = () => {
  const resolver = (globalThis as any).useRuntimeConfig
  if (typeof resolver === 'function') {
    return resolver()
  }

  return {}
}

export const useNuxtApp = () => {
  const resolver = (globalThis as any).useNuxtApp
  if (typeof resolver === 'function') {
    return resolver()
  }

  return {}
}

export const useRequestURL = () => {
  const resolver = (globalThis as any).useRequestURL
  if (typeof resolver === 'function') {
    return resolver()
  }

  return new URL('http://localhost/')
}
