/** @vitest-environment jsdom */
/// <reference types="vitest/jsdom" />
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import ContentVideoField from "../../app/components/admin/ContentVideoField.vue";

const mocks = vi.hoisted(() => ({
  uploadImage: vi.fn(),
  requestFetch: vi.fn(),
}));

vi.mock("#imagekit/composables/useImageKit", () => ({
  useImageKit: () => ({ uploadImage: mocks.uploadImage }),
}));

vi.mock("#imports", () => ({
  useRequestFetch: () => mocks.requestFetch,
}));

const empty = { url: "", width: null, height: null, type: null };

/** Fires a file input's change event with one file. */
const chooseFile = async (input: HTMLInputElement, file: File) => {
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new Event("change"));
  await flushPromises();
};

describe("ContentVideoField", () => {
  beforeEach(() => {
    mocks.uploadImage.mockReset();
    mocks.requestFetch.mockReset();
  });

  it("shows a placeholder without a video", () => {
    const wrapper = mount(ContentVideoField, { props: { modelValue: empty } });
    expect(wrapper.find("video").exists()).toBe(false);
    expect(wrapper.text()).toContain("No video");
    expect(wrapper.text()).not.toContain("Remove");
  });

  it("uploads to ImageKit and emits the URL with the file's type", async () => {
    mocks.uploadImage.mockResolvedValue({ url: "https://ik.test/rs/clip.mp4" });
    const wrapper = mount(ContentVideoField, { props: { modelValue: empty, folder: "rs" } });
    const [imageKitInput] = wrapper.findAll<HTMLInputElement>('input[type="file"]');
    await chooseFile(imageKitInput.element, new File(["x"], "clip.mp4", { type: "video/mp4" }));
    expect(mocks.uploadImage).toHaveBeenCalledWith(expect.any(File), { folder: "rs", fileName: "clip.mp4" });
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([
      { url: "https://ik.test/rs/clip.mp4", width: null, height: null, type: "video/mp4" },
    ]);
  });

  it("uploads to the local store and rejects non-video files", async ({ onTestFinished }) => {
    // Node's FormData rejects files created by jsdom's File constructor.
    vi.stubGlobal("FormData", jsdom.window.FormData);
    onTestFinished(() => vi.unstubAllGlobals());
    mocks.requestFetch.mockResolvedValue({
      success: true,
      video: { name: "clip.webm", url: "/videos/clip.webm", type: "video/webm", size: 9 * 1024 * 1024, updatedAt: "" },
    });
    const wrapper = mount(ContentVideoField, { props: { modelValue: empty } });
    const [, localInput] = wrapper.findAll<HTMLInputElement>('input[type="file"]');

    await chooseFile(localInput.element, new File(["x"], "photo.png", { type: "image/png" }));
    expect(mocks.requestFetch).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Choose a video file");

    await chooseFile(localInput.element, new File(["x"], "clip.webm", { type: "video/webm" }));
    expect(mocks.requestFetch).toHaveBeenCalledWith("/api/content/local-videos", expect.objectContaining({ method: "POST" }));
    const value = wrapper.emitted("update:modelValue")?.at(-1)?.[0];
    expect(value).toEqual({ url: "/videos/clip.webm", width: null, height: null, type: "video/webm" });

    await wrapper.setProps({ modelValue: value });
    expect(wrapper.text()).toContain("Served from this site");
    expect(wrapper.text()).toContain("MP4 (H.264) is the format");
    expect(wrapper.text()).toContain("Large for a share clip (9.0 MB)");
  });

  it("reads the pixel size from the loaded video and clears on Remove", async () => {
    const wrapper = mount(ContentVideoField, {
      props: { modelValue: { url: "https://cdn.test/og.mp4", width: null, height: null, type: "video/mp4" } },
    });
    const video = wrapper.find("video").element as HTMLVideoElement;
    Object.defineProperty(video, "videoWidth", { value: 1200 });
    Object.defineProperty(video, "videoHeight", { value: 630 });
    Object.defineProperty(video, "duration", { value: 6 });
    video.dispatchEvent(new Event("loadedmetadata"));
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([
      { url: "https://cdn.test/og.mp4", width: 1200, height: 630, type: "video/mp4" },
    ]);

    await wrapper.findAll("button").find((button) => button.text() === "Remove")!.trigger("click");
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([empty]);
  });

  it("commits a typed URL and infers its type", async () => {
    const wrapper = mount(ContentVideoField, { props: { modelValue: empty } });
    const input = wrapper.find<HTMLInputElement>('input[type="text"]');
    await input.setValue("https://cdn.test/loop.webm");
    await input.trigger("change");
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([
      { url: "https://cdn.test/loop.webm", width: null, height: null, type: "video/webm" },
    ]);
  });
});
