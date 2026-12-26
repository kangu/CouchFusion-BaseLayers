import { createError } from '#app'
import { useAuthStore } from '#imports'
import type { AuthUser } from '../stores/auth'

export default defineNuxtRouteMiddleware(async (to) => {
  const authStore = useAuthStore()

  if (!authStore.user) {
    const { data } = await useFetch<AuthUser>('/api/login', {
      query: { cache: Date.now() }
    })

    if (data.value) {
      authStore.setLoggedUser(data.value)
    }
  }

  const allowedRoles = Array.isArray(to.meta.authAllowedRoles) && to.meta.authAllowedRoles.length
    ? to.meta.authAllowedRoles
    : ['admin']
  const roles = Array.isArray(authStore.user?.roles) ? authStore.user?.roles : []

  const hasRole = authStore.user && allowedRoles.some((role) => roles.includes(role))

  if (!hasRole) {
    throw createError({ statusCode: 403, statusMessage: 'Access denied' })
  }
})
