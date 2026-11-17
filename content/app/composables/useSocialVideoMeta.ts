import { computed, unref, type MaybeRef } from "vue";
import { useRequestURL } from "#imports";
import { normalizeSeoVideoFields } from "#content/utils/page-documents";

type SocialVideoMetaOptions = {
  /** The page document's `seo` object (reads `video`, `videoWidth`, `videoHeight`, `videoType`). */
  seo: MaybeRef<Record<string, any> | null | undefined>;
  /**
   * Origin used to make a root-relative video path (a local upload such as `/videos/clip.mp4`) absolute.
   * Defaults to the current request's origin.
   */
  origin?: MaybeRef<string | null | undefined>;
};

const VIDEO_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

/** MIME type of a video URL from its file extension, or null when unknown. */
export const videoTypeFromUrl = (url: string): string | null => {
  const extension = url.split(/[?#]/)[0]?.split(".").pop()?.toLowerCase() ?? "";
  return VIDEO_TYPES[extension] ?? null;
};

/**
 * Open Graph video tags for a page's optional og:video asset, the video counterpart of `useSocialImageMeta`:
 * `og:video`, `og:video:url`, `og:video:secure_url` (https only), `og:video:type`, `og:video:width` and
 * `og:video:height`. The type comes from `seo.videoType`, else the file extension; the size from
 * `seo.videoWidth`/`videoHeight` (the builder detects both). Returns an empty list when the page has no video.
 */
export const useSocialVideoMeta = (options: SocialVideoMetaOptions) => {
  const requestOrigin = useRequestURL().origin;

  const meta = computed(() => {
    const fields = normalizeSeoVideoFields(unref(options.seo));
    if (!fields.video) {
      return [];
    }

    const origin = String(unref(options.origin) || requestOrigin || "").replace(/\/+$/, "");
    const url = fields.video.startsWith("/") ? `${origin}${fields.video}` : fields.video;
    const type = fields.videoType ?? videoTypeFromUrl(url);

    const entries: Array<{ property: string; content: string }> = [
      { property: "og:video", content: url },
      { property: "og:video:url", content: url },
    ];
    if (url.startsWith("https://")) {
      entries.push({ property: "og:video:secure_url", content: url });
    }
    if (type) {
      entries.push({ property: "og:video:type", content: type });
    }
    if (fields.videoWidth && fields.videoHeight) {
      entries.push(
        { property: "og:video:width", content: String(fields.videoWidth) },
        { property: "og:video:height", content: String(fields.videoHeight) },
      );
    }
    return entries;
  });

  return {
    socialVideoMeta: meta,
  };
};
