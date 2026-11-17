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

Apps that do not pass `social` render exactly as before. First consumer: `apps/radustanciu` (2026-11-16).

Update 2026-11-17: og:video tags are no longer part of the `social` option (the short-lived `videoSize`
setting is removed). They are generated for every consumer from the page's stored video fields; see
`2026-11-17-og-video-asset.md`. `social.siteUrl` is still used to make a local video path absolute.
