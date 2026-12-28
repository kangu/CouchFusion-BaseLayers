# Internal content pages

To offer **Internal** in the status filter and page selectors at `/admin/pages`, set `runtimeConfig.public.content.internalPages` to `true` in the consuming app. The option defaults to `false`. A document already marked Internal retains its status even if the option is later disabled.

| Publication state | Anonymous page read | Editor access | Eligible for a sitemap |
| --- | --- | --- | --- |
| Published | Yes | Yes | Subject to route and document filters |
| Draft | No | Yes | No |
| Internal | No | Yes | No |

Use `publicationState: "internal"` for a layout or reusable section. An application can load the record server-side, validate its contents and use it in another page. The shared layer does not expose a new public read endpoint for building blocks. Internal content is also ineligible for public page experiments. A Draft remains work in progress.

The editor-only `PATCH /api/content/pages/publication-state` accepts `published`, `draft` or `internal`. Publication belongs to the default-locale master. Localized reads and save responses reflect that state. Legacy documents without an explicit state keep the existing Published default. The control-plane operations `page.create` and `page.publication` accept the same values.

Existing consumers can keep their current settings. No migration runs on startup. See the [sitemap layer options](../../sitemap-xml/docs/README.md) to add application-owned routes or filters.
