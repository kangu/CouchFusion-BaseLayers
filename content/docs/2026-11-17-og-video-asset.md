# og:video asset (social preview video)

Pages can carry an optional **og:video** next to the social image. The builder edits it, the server stores and
normalises it, and the page head emits the Open Graph video tags.

## Data (`page.seo`)

| Field | Value |
|---|---|
| `video` | absolute http(s) URL, or a root-relative path (`/videos/clip.mp4`, local uploads) |
| `videoWidth`, `videoHeight` | pixels (positive integers), detected by the builder |
| `videoType` | `video/*` MIME type (from the upload or the URL extension) |

- Normalisers: `normalizeSeoVideo`, `normalizeSeoVideoDimension`, `normalizeSeoVideoType`,
  `normalizeSeoVideoFields` in `utils/page-documents.ts`. Size/type only survive next to a valid `video`.
- Save (`server/utils/content-documents.ts` `sanitiseIncomingDocument`): a payload whose `seo` contains `video`
  (null clears) owns all four fields; one that omits `video` keeps the stored ones. **Fix:** before this change
  the save normaliser dropped `seo.video` entirely.
- Translations: a locale document without its own video inherits the master's (`GET /api/content/pages`),
  like the social image.
- Control operations (`page.create` / `page.update`): `seo.video`, `seo.videoWidth`, `seo.videoHeight`,
  `seo.videoType` are accepted and validated; the metadata keys are only accepted alongside `seo.video` in the same
  patch. `check` previews report `seo.video`. Page listings include the video fields only for pages that have one.

## Builder

`app/components/admin/ContentVideoField.vue` (used in the Workbench SEO panel under "Social preview video"):

- Upload to ImageKit (`useImageKit().uploadImage`; the ImageKit upload route accepts `video/*`) or to the local
  store; pick an existing local video; or paste a URL.
- Preview (muted loop) and auto-detected `width×height`, duration and type.
- Advisory warnings: non-MP4, plain http, > 5 MB, > 30 s. Nothing is blocked.
- The SEO card label shows "· with video" when a page has one.

Local store: `server/utils/local-videos.ts`, `POST`/`GET /api/content/local-videos` (admin session; `.mp4 .m4v
.webm .mov`, 50 MB max), files in `<app>/public/videos`, served as `/videos/<name>`.

## Head tags

`app/composables/useSocialVideoMeta.ts` (counterpart of `useSocialImageMeta`) emits `og:video`, `og:video:url`,
`og:video:secure_url` (https only), `og:video:type`, `og:video:width`, `og:video:height`. Root-relative paths
are made absolute with `social.siteUrl` when the app passes it to `useContentPageMeta`, else the request origin.
It is used by `useContentPageMeta` (always, like the image tags) and by `useContentPage` when `head` is enabled.
Pages without a video emit nothing new, so other apps' output is unchanged.

## Tests

`tests/seo-video.spec.ts`, `tests/admin/content-video-field.spec.ts`, the "og:video seo fields" block in
`tests/server/control-page-operations.spec.ts`. The shared test config gained a `#imagekit` alias and the
`#imports` stub a `useRequestURL`.
