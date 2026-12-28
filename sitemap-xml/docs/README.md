# XML sitemap

Extend the `content`, `database` and `sitemap-xml` layers to serve `/sitemap.xml` and `/api/sitemap.xml`. Existing applications need no configuration changes.

The default handler reads the content database's `content/by_path` view, discovered static routes in `runtimeConfig.content.sitemap.staticRoutes` and `appConfig.content.sitemapExtraRoutes`. It keeps the existing ignored prefixes, navigation and `meta.sitemap.exclude` checks, URL ordering, XML escaping, last-modified timestamps and no-cache headers. A Draft or Internal page group cannot be added back through a static route, an extra route or an application provider. Documents without a publication state retain the legacy Published default.

The default origin lookup checks `runtimeConfig.public.siteUrl`, `public.siteURL`, then `siteUrl`. It falls back to the forwarded protocol and host, then the request host with HTTPS as the default protocol.

## Optional application policy

To customize generation, put the following handler in the consuming app's `server/api/sitemap.xml.get.ts`. Import application-specific data sources only in the app.

```ts
import { createSitemapHandler } from '#sitemap-xml/server/sitemap'

export default createSitemapHandler({
  routes: () => ['/events', { path: '/events/open-house', updatedAt: '2026-04-04' }],
})
```

In the consuming app's `server/routes/sitemap.xml.ts`, export the same handler for the root URL.

```ts
export { default } from '../api/sitemap.xml.get'
```

Every factory option is independent and optional.

| Option | Behavior |
| --- | --- |
| `routes(event)` | Returns an array or a promise of an array. Accepts local paths and objects with `path` and optional `lastmod` or `updatedAt`. The app must select publicly accessible records. Explicit routes bypass automatic Nuxt page-prefix exclusions. Reserved and manually ignored prefixes still apply. |
| `includeConfiguredRoutes` | Defaults to `true`. Set it to `false` to skip discovered static routes and configured extra routes. The content view and any provider still run. |
| `includeContent({ path, basePath, doc })` | Synchronously narrows eligible content entries. Return `false` to omit a document. Independently filter any explicit routes that the application supplies. |
| `origin(event)` | Returns the application's canonical HTTP or HTTPS origin for this request. |

Use the factory separately in each application. Options never change the exported default handler or require other consumers to install catalog layers.
