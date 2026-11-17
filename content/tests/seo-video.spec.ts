import { describe, expect, it, afterEach } from "vitest";
import { ref } from "vue";
import {
  normalizeSeoVideo,
  normalizeSeoVideoFields,
  minimalToContentDocument,
  contentToMinimalDocument,
} from "#content/utils/page-documents";
import { sanitiseIncomingDocument } from "../server/utils/content-documents";
import { useSocialVideoMeta, videoTypeFromUrl } from "#content/app/composables/useSocialVideoMeta";

const clip = {
  video: "https://cdn.test/og/home.mp4",
  videoWidth: 1200,
  videoHeight: 630,
  videoType: "video/mp4",
};

describe("og:video normalisers", () => {
  it("accepts absolute http(s) URLs and root-relative paths only", () => {
    expect(normalizeSeoVideo(" https://cdn.test/a.mp4 ")).toBe("https://cdn.test/a.mp4");
    expect(normalizeSeoVideo("/videos/a.mp4")).toBe("/videos/a.mp4");
    expect(normalizeSeoVideo("//evil.test/a.mp4")).toBeNull();
    expect(normalizeSeoVideo("videos/a.mp4")).toBeNull();
    expect(normalizeSeoVideo("javascript:alert(1)")).toBeNull();
    expect(normalizeSeoVideo("")).toBeNull();
    expect(normalizeSeoVideo(42)).toBeNull();
  });

  it("keeps valid size and type next to a video and drops them without one", () => {
    expect(normalizeSeoVideoFields({ ...clip, videoWidth: "1200", videoType: "VIDEO/MP4" })).toEqual(clip);
    expect(normalizeSeoVideoFields({ ...clip, videoWidth: -1, videoHeight: 1.5, videoType: "image/png" })).toEqual({
      video: clip.video,
      videoWidth: null,
      videoHeight: null,
      videoType: null,
    });
    expect(normalizeSeoVideoFields({ video: null, videoWidth: 1200, videoHeight: 630, videoType: "video/mp4" })).toEqual({
      video: null,
      videoWidth: null,
      videoHeight: null,
      videoType: null,
    });
  });

  it("round-trips through the minimal document converters", () => {
    const stored = minimalToContentDocument({ path: "/", title: "Home", body: { type: "minimal", value: [] }, seo: { title: "T", description: "D", ...clip } } as any);
    expect(stored.seo).toMatchObject(clip);
    expect(contentToMinimalDocument(stored).seo).toMatchObject(clip);
  });
});

describe("page save normaliser", () => {
  const existing = { _id: "page-/", path: "/", title: "Home", seo: { title: "T", description: "D", image: null, ...clip } };

  it("stores the video fields a save sends", () => {
    const saved = sanitiseIncomingDocument({ path: "/", seo: { title: "T", description: "D", video: "/videos/b.mp4", videoWidth: 640, videoHeight: 360, videoType: "video/webm" } }, { existing: { path: "/" }, isCreate: false });
    expect(saved.seo).toMatchObject({ video: "/videos/b.mp4", videoWidth: 640, videoHeight: 360, videoType: "video/webm" });
  });

  it("keeps the stored video when a save omits it, and clears it on video: null", () => {
    const kept = sanitiseIncomingDocument({ path: "/", seo: { title: "New" } }, { existing, isCreate: false });
    expect(kept.seo).toMatchObject(clip);
    const cleared = sanitiseIncomingDocument({ path: "/", seo: { title: "New", video: null } }, { existing, isCreate: false });
    expect(cleared.seo).toMatchObject({ video: null, videoWidth: null, videoHeight: null, videoType: null });
  });
});

describe("useSocialVideoMeta", () => {
  afterEach(() => {
    delete (globalThis as any).useRequestURL;
  });

  it("emits the full og:video tag set for an https clip", () => {
    const { socialVideoMeta } = useSocialVideoMeta({ seo: ref(clip) });
    expect(socialVideoMeta.value).toEqual([
      { property: "og:video", content: clip.video },
      { property: "og:video:url", content: clip.video },
      { property: "og:video:secure_url", content: clip.video },
      { property: "og:video:type", content: "video/mp4" },
      { property: "og:video:width", content: "1200" },
      { property: "og:video:height", content: "630" },
    ]);
  });

  it("resolves a local upload against the given origin, else the request origin", () => {
    const seo = ref({ video: "/videos/clip.webm" });
    expect(useSocialVideoMeta({ seo, origin: "https://site.test/" }).socialVideoMeta.value).toEqual([
      { property: "og:video", content: "https://site.test/videos/clip.webm" },
      { property: "og:video:url", content: "https://site.test/videos/clip.webm" },
      { property: "og:video:secure_url", content: "https://site.test/videos/clip.webm" },
      { property: "og:video:type", content: "video/webm" },
    ]);
    (globalThis as any).useRequestURL = () => new URL("http://localhost:7833/admin");
    expect(useSocialVideoMeta({ seo }).socialVideoMeta.value[0]).toEqual({ property: "og:video", content: "http://localhost:7833/videos/clip.webm" });
  });

  it("emits nothing without a video and infers types from extensions", () => {
    expect(useSocialVideoMeta({ seo: ref({ image: "https://cdn.test/a.png" }) }).socialVideoMeta.value).toEqual([]);
    expect(videoTypeFromUrl("https://cdn.test/a.MOV?tr=w-100")).toBe("video/quicktime");
    expect(videoTypeFromUrl("https://cdn.test/a")).toBeNull();
  });
});
