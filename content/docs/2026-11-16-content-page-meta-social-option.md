# `useContentPageMeta`: opt-in `social` option (Open Graph, Twitter, canonical)

`layers/content/app/composables/useContentPageMeta.ts` accepts an optional `social` object:

```ts
useContentPageMeta({
  pageDocument,
  defaultTitle: 'Site',
  defaultDescription: 'Site description',
  social: {
    siteUrl: computed(() => runtimeConfig.public.siteUrl), // enables canonical + og:url
    path: computed(() => route.path),                       // query/hash are stripped
    siteName: 'Site',                                       // og:site_name
    locale: 'en_US',                                        // og:locale (optional)
  },
})
```

When `social` is passed, the head also gets `og:type=website`, `og:title`, `og:description`,
`twitter:title`, `twitter:description`, `twitter:card=summary` (unless the page's `seo.image` already set
`summary_large_image`), and, when `siteUrl` is non-empty, `og:url` plus `<link rel="canonical">`.
The returned head now also has a `link` array.

Pages with a valid `seo.image` receive `twitter:card=summary_large_image`, `twitter:image`,
`twitter:title` and a non-empty `twitter:description` when available, even without `social`.
Pass the full computed head to `useHead` so crawlers receive the tags in the initial HTML.
Without an image, only sites that pass `social` get a summary card.

Update 2026-11-17: og:video tags are no longer part of the `social` option (the short-lived `videoSize`
setting is removed). They are generated for every consumer from the page's stored video fields; see
`2026-11-17-og-video-asset.md`. `social.siteUrl` is still used to make a local video path absolute.
