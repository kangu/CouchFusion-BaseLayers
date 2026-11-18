import { computed, onBeforeUnmount, onMounted, ref, watchPostEffect } from 'vue'
import { useAsyncData, useNuxtApp, useRequestEvent, useRoute, useRuntimeConfig, useState } from '#imports'
import type { ContentPageDocument } from '#content/types/content-page'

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
    const preview = useState('content-experiment-preview', () => 'inline-preview' in route.query)
    const skip = computed(() => !enabled || preview.value || 'inline-preview' in route.query)
    const key = computed(() => 'content-experiment:' + route.path + ':' + skip.value)
    const request = useAsyncData(key, async () => {
        if (skip.value || import.meta.prerender) return { delivery: null }
        try {
            const url = '/api/content/experiment-delivery?' + new URLSearchParams({ path: route.path })
            if (import.meta.server && event) {
                const response = await event.fetch(url)
                if (!response.ok || response.headers.get('X-Content-Experiment-Page') !== 'untested') {
                    event.node.res.setHeader('Cache-Control', 'private, no-store')
                }
                if (!response.ok) return { delivery: null }
                for (const cookie of response.headers.getSetCookie()) event.node.res.appendHeader('Set-Cookie', cookie)
                return await response.json() as { delivery: Delivery | null }
            }
            return await $fetch<{ delivery: Delivery | null }>(url)
        } catch {
            if (import.meta.server) event?.node.res.setHeader('Cache-Control', 'private, no-store')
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
