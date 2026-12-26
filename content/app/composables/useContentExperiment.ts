import { computed, onBeforeUnmount, onMounted, ref, watchPostEffect } from 'vue'
import { useAsyncData, useNuxtApp, useRequestEvent, useRequestFetch, useResponseHeader, useRoute, useRuntimeConfig, useState } from '#imports'
import type { ContentPageDocument } from '#content/types/content-page'

// Nuxt 4 exposes the Node response. Nuxt 5 exposes Web response headers.
type CookieEvent =
    | { node: { res: Pick<import('node:http').ServerResponse, 'getHeader' | 'setHeader'> } }
    | { url: unknown; res: { headers: Headers } }

function appendCookies(event: CookieEvent, cookies: string[]) {
    if (!cookies.length) return
    if ('url' in event) {
        for (const cookie of cookies) event.res.headers.append('Set-Cookie', cookie)
    } else {
        const res = event.node.res
        const current = res.getHeader('Set-Cookie')
        const previous = Array.isArray(current) ? current : current ? [String(current)] : []
        res.setHeader('Set-Cookie', [...previous, ...cookies])
    }
}

interface Delivery {
    path: string
    id: string
    concluded?: boolean
    variant: 'A' | 'B'
    body: ContentPageDocument['body']
}

/** Resolve the public page's assigned body once for SSR and hydration, then record visible exposure. */
export function useContentExperiment() {
    const route = useRoute()
    const enabled = useRuntimeConfig().public.content?.experiments?.enabled === true
    const app = useNuxtApp()
    const event = useRequestEvent()
    const requestFetch = useRequestFetch()
    const cacheControl = useResponseHeader('cache-control')
    const preview = useState('content-experiment-preview', () => 'inline-preview' in route.query)
    const skip = computed(() => !enabled || preview.value || 'inline-preview' in route.query)
    const key = computed(() => 'content-experiment:' + route.path + ':' + skip.value)
    const request = useAsyncData(key, async () => {
        if (skip.value || import.meta.prerender) return { delivery: null }
        try {
            const url = '/api/content/experiment-delivery?' + new URLSearchParams({ path: route.path })
            if (import.meta.server && event) {
                return await requestFetch<{ delivery: Delivery | null }>(url, {
                    retry: 0,
                    onResponse({ response }) {
                        if (!response.ok || response.headers.get('X-Content-Experiment-Page') !== 'untested') {
                            cacheControl.value = 'private, no-store'
                        }
                        if (response.ok) appendCookies(event, response.headers.getSetCookie())
                    },
                })
            }
            return await $fetch<{ delivery: Delivery | null }>(url)
        } catch {
            if (import.meta.server) cacheControl.value = 'private, no-store'
            return { delivery: null }
        }
    }, { getCachedData: (key, nuxt) => nuxt.isHydrating ? nuxt.payload.data[key] : undefined })

    const delivery = computed(() => {
        const value = request.data.value?.delivery
        return value?.path === route.path && !skip.value ? value : null
    })
    const visible = ref(false)
    const visibilityChanged = () => { visible.value = document.visibilityState === 'visible' }
    onMounted(() => {
        visibilityChanged()
        document.addEventListener('visibilitychange', visibilityChanged)
    })
    onBeforeUnmount(() => document.removeEventListener('visibilitychange', visibilityChanged))
    let last = ''
    watchPostEffect(() => {
        const current = delivery.value
        if (!current) { last = ''; return }
        if (current.concluded || !visible.value || last === current.id) return
        last = current.id
        void app.$analytics?.trackEvent('experiment_exposure', {
            experimentId: current.id,
            variant: current.variant,
        })
    })
    return { ready: request, delivery }
}
