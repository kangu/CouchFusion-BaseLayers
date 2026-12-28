import { describe, expect, it } from "vitest";
import { ref } from "vue";
import { useContentPageMeta } from "#content/app/composables/useContentPageMeta";
import type { MinimalContentDocument } from "#content/app/utils/contentBuilder";

const image = "https://cdn.example.com/preview.webp";

function pageMeta(social?: { siteUrl: string }) {
  const pageDocument = ref<MinimalContentDocument>({
    id: "page-/index", path: "/", stem: "index", extension: "md",
    title: "Home", navigation: true, meta: {}, body: { type: "minimal", value: [] },
    seo: { title: "Welcome", description: "Page preview", image },
  });
  const { head } = useContentPageMeta({
    pageDocument, defaultTitle: "Site", defaultDescription: "Site preview", social,
  });
  const twitter = () => head.value.meta.filter(tag => "name" in tag && tag.name.startsWith("twitter:"));
  return { pageDocument, head, twitter };
}

describe("Content page Twitter cards", () => {
  it.each([undefined, { siteUrl: "https://example.com" }])("emits one complete image card with social = %j", social => {
    const { head, twitter } = pageMeta(social);
    expect(twitter()).toHaveLength(4);
    expect(twitter()).toEqual(expect.arrayContaining([
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: image },
      { name: "twitter:title", content: "Welcome" },
      { name: "twitter:description", content: "Page preview" },
    ]));
    expect(head.value.meta).toContainEqual({ property: "og:image", content: image });
    expect(head.value.link).toHaveLength(social ? 1 : 0);
  });

  it("drops the image card on navigation and keeps summaries opt-in", () => {
    for (const social of [undefined, { siteUrl: "https://example.com" }]) {
      const { pageDocument, twitter } = pageMeta(social);
      expect(twitter()).toContainEqual({ name: "twitter:image", content: image });
      pageDocument.value.seo = { title: "", description: "", image: null };
      expect(twitter()).toEqual(social ? [
        { name: "twitter:title", content: "Home" },
        { name: "twitter:description", content: "Site preview" },
        { name: "twitter:card", content: "summary" },
      ] : []);
    }
  });
});
