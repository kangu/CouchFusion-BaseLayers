import { describe, expect, test } from 'bun:test'
import fs from 'node:fs/promises'
import { DEFAULT_LAZY_HYDRATION_MARGIN, lazyHydrationMargin } from '../../utils/lazy-hydration.ts'

// A block as the plugin sees it: its PascalCase name plus kebab aliases.
const hero = ['ProstiHeroHall', 'prosti-hero-hall']

describe('lazyHydrationMargin', () => {
  test('hydrates on load when the app does not opt in', () => {
    expect(lazyHydrationMargin(hero, undefined)).toBeNull()
    expect(lazyHydrationMargin(hero, null)).toBeNull()
    expect(lazyHydrationMargin(hero, false)).toBeNull()
  })

  test('hydrates near the viewport once the app opts in', () => {
    expect(lazyHydrationMargin(hero, {})).toBe(DEFAULT_LAZY_HYDRATION_MARGIN)
    expect(lazyHydrationMargin(hero, { rootMargin: '50% 0px' })).toBe('50% 0px')
    expect(lazyHydrationMargin(hero, { rootMargin: '' })).toBe(DEFAULT_LAZY_HYDRATION_MARGIN)
  })

  test('eager blocks hydrate on load, matched by name or alias', () => {
    expect(lazyHydrationMargin(hero, { eager: ['prosti-hero-hall'] })).toBeNull()
    expect(lazyHydrationMargin(hero, { eager: ['ProstiHeroHall'] })).toBeNull()
    expect(lazyHydrationMargin(['ProstiMap', 'prosti-map'], { eager: ['prosti-hero-hall'] }))
      .toBe(DEFAULT_LAZY_HYDRATION_MARGIN)
  })
})

test('the content plugin registers blocks through lazyHydrationMargin', async () => {
  const source = await fs.readFile(
    new URL('../../app/plugins/register-project-content-components.ts', import.meta.url),
    'utf8'
  )
  expect(source).toContain('lazyHydrationMargin([registration.name, ...registration.aliases], lazy)')
  expect(source).toContain('hydrate: hydrateOnVisible({ rootMargin: margin })')
  expect(source).toContain('margin === null')
})
