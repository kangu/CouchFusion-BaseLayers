import { computed, unref, type MaybeRef, type Ref } from "vue";
import { useSocialImageMeta } from "#content/app/composables/useSocialImageMeta";
import { useSocialVideoMeta } from "#content/app/composables/useSocialVideoMeta";
import type { MinimalContentDocument } from "#content/app/utils/contentBuilder";

/**
 * Opt-in social and canonical tags. Apps that pass this get Open Graph / Twitter text tags, and,
 * when `siteUrl` is set, an absolute canonical link and `og:url`. Apps that omit it keep the
 * original output (title, description and the optional social image only).
 */
interface ContentPageSocialOptions {
  /** Public origin of the site, e.g. `https://example.com`. Enables canonical + og:url. */
  siteUrl?: MaybeRef<string | null | undefined>;
  /** Path of the current page, e.g. `/projects`. Query strings are never part of the canonical. */
  path?: MaybeRef<string | null | undefined>;
  /** Site name for `og:site_name`. */
  siteName?: string;
  /** Open Graph locale, e.g. `en_US`. */
  locale?: MaybeRef<string | null | undefined>;
}

interface UseContentPageMetaOptions {
  pageDocument: Ref<MinimalContentDocument | null>;
  defaultTitle: string;
  defaultDescription: string;
  social?: ContentPageSocialOptions;
}

/**
 * Builds the head object (title, meta, link) for a content page from its stored SEO fields.
 * Returns `{ head }`, a computed value meant to be passed to `useHead`.
 */
export const useContentPageMeta = (options: UseContentPageMetaOptions) => {
  const { pageDocument, defaultTitle, defaultDescription, social } = options;

  const { socialImageMeta } = useSocialImageMeta({
    image: computed(() => pageDocument.value?.seo.image),
  });
  // Like the image, og:video tags are emitted for every consumer whenever the page has a video.
  const { socialVideoMeta } = useSocialVideoMeta({
    seo: computed(() => pageDocument.value?.seo),
    origin: social?.siteUrl,
  });

  /** Absolute canonical URL, or null when the app did not configure a site URL. */
  const canonicalUrl = computed(() => {
    const siteUrl = String(unref(social?.siteUrl) ?? "").trim().replace(/\/+$/, "");
    if (!social || !siteUrl) {
      return null;
    }
    const rawPath = String(unref(social.path) ?? "/").split(/[?#]/)[0] || "/";
    const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
    return `${siteUrl}${path.startsWith("/") ? path : `/${path}`}`;
  });

  const head = computed(() => {
    const title =
      pageDocument.value?.seo.title ||
      pageDocument.value?.title ||
      defaultTitle;
    const description =
      pageDocument.value?.seo.description ||
      defaultDescription;
    const imageMeta = socialImageMeta.value ?? [];

    const meta: Array<{ name: string; content: string } | { property: string; content: string }> = [
      {
        name: "description",
        content: description,
      },
      ...imageMeta,
      ...socialVideoMeta.value,
    ];
    const link: Array<Record<string, string>> = [];

    if (social) {
      meta.push(
        { property: "og:type", content: "website" },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
      );
      if (social.siteName) {
        meta.push({ property: "og:site_name", content: social.siteName });
      }
      const locale = unref(social.locale);
      if (locale) {
        meta.push({ property: "og:locale", content: locale });
      }
      if (!imageMeta.some((entry) => "name" in entry && entry.name === "twitter:card")) {
        meta.push({ name: "twitter:card", content: "summary" });
      }
      if (canonicalUrl.value) {
        meta.push({ property: "og:url", content: canonicalUrl.value });
        link.push({ rel: "canonical", href: canonicalUrl.value });
      }
    }

    return {
      title,
      meta,
      link,
    };
  });

  return {
    head,
  };
};
