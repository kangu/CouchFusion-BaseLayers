/**
 * Opt-in lazy hydration for content blocks (`appConfig.content.lazyHydration`, read by
 * `app/plugins/register-project-content-components.ts`). In Nuxt 4 an app sets it in
 * `nuxt.config.ts` → `appConfig`, or in `app/app.config.ts`; a root `app.config.ts` is not loaded.
 */
export type LazyHydrationConfig = {
    /** IntersectionObserver margin for "near the viewport" (default: one viewport ahead). */
    rootMargin?: string
    /** Blocks (name or alias) that hydrate on load. */
    eager?: string[]
}

export const DEFAULT_LAZY_HYDRATION_MARGIN = '100% 0px'

/**
 * The margin a block hydrates at, or `null` when it hydrates on load: lazy hydration is off, or one
 * of the block's names is in `eager`.
 */
export function lazyHydrationMargin(
    names: string[],
    config: LazyHydrationConfig | false | null | undefined
): string | null {
    if (!config) return null
    const eager = config.eager ?? []
    if (names.some((name) => eager.includes(name))) return null
    return config.rootMargin || DEFAULT_LAZY_HYDRATION_MARGIN
}
