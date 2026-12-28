import { describe, expect, it } from "vitest";
import {
  detectImageSignature,
  imageSignatureMatchesExtension,
  videoSignatureMatchesExtension,
} from "../../server/utils/media-signatures";
import { isAllowedImage } from "../../server/utils/local-images";
import {
  localVideoType,
  videoContentMatchesExtension,
} from "../../server/utils/local-videos";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF87 = Buffer.from("GIF87a\x01\x00", "latin1");
const GIF89 = Buffer.from("GIF89a\x01\x00", "latin1");
const WEBP = Buffer.concat([Buffer.from("RIFF", "latin1"), Buffer.alloc(4), Buffer.from("WEBP", "latin1")]);
const BMP = Buffer.from([0x42, 0x4d, 0x26, 0x00, 0x00, 0x00]);

const ftyp = (major: string, compatible: string[] = []) => {
  const box = Buffer.alloc(16 + compatible.length * 4);
  box.writeUInt32BE(box.length, 0);
  box.write("ftyp", 4, "latin1");
  box.write(major, 8, "latin1");
  box.writeUInt32BE(0, 12);
  compatible.forEach((brand, index) => box.write(brand, 16 + index * 4, "latin1"));
  return box;
};

const AVIF = ftyp("avif", ["mif1", "miaf"]);
const MP4 = ftyp("isom", ["isom", "mp42"]);
const M4V = ftyp("M4V ", ["M4V ", "mp42"]);
const MOV = ftyp("qt  ", ["qt  "]);
const WEBM = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
  Buffer.from("webm", "latin1"),
  Buffer.alloc(8),
]);

const HTML = Buffer.from("<html><script>alert(1)</script></html>", "utf8");

describe("local image upload validation", () => {
  it("no longer allows SVG uploads", () => {
    expect(isAllowedImage("logo.svg")).toBe(false);
    expect(isAllowedImage("logo.SVG")).toBe(false);
    expect(isAllowedImage("photo.png")).toBe(true);
    expect(isAllowedImage("photo.avif")).toBe(true);
  });

  it.each([
    ["photo.png", PNG, "png"],
    ["photo.jpg", JPEG, "jpeg"],
    ["photo.jpeg", JPEG, "jpeg"],
    ["photo.gif", GIF89, "gif"],
    ["photo.webp", WEBP, "webp"],
    ["photo.avif", AVIF, "avif"],
    ["photo.bmp", BMP, "bmp"],
  ] as const)("accepts %s with matching bytes", (fileName, data, format) => {
    expect(detectImageSignature(data)).toBe(format);
    expect(imageSignatureMatchesExtension(fileName, data)).toBe(true);
  });

  it("recognizes both GIF versions", () => {
    expect(imageSignatureMatchesExtension("animation.gif", GIF87)).toBe(true);
    expect(imageSignatureMatchesExtension("animation.gif", GIF89)).toBe(true);
  });

  it("rejects content that does not match the extension", () => {
    expect(imageSignatureMatchesExtension("photo.png", JPEG)).toBe(false);
    expect(imageSignatureMatchesExtension("photo.jpg", PNG)).toBe(false);
    expect(imageSignatureMatchesExtension("photo.png", HTML)).toBe(false);
    expect(imageSignatureMatchesExtension("renamed.png", Buffer.from("<svg></svg>"))).toBe(false);
    expect(imageSignatureMatchesExtension("photo.gif", Buffer.from("GIF88a"))).toBe(false);
    expect(imageSignatureMatchesExtension("photo.webp", Buffer.from("RIFF0000WAVE"))).toBe(false);
    expect(imageSignatureMatchesExtension("photo.avif", MP4)).toBe(false);
    expect(imageSignatureMatchesExtension("photo.svg", Buffer.from("<svg></svg>"))).toBe(false);
  });
});

describe("local video upload validation", () => {
  it.each([
    ["clip.mp4", MP4],
    ["clip.m4v", M4V],
    ["clip.mov", MOV],
    ["clip.webm", WEBM],
  ])("accepts %s with matching bytes", (fileName, data) => {
    expect(localVideoType(fileName)).not.toBeNull();
    expect(videoContentMatchesExtension(fileName, data)).toBe(true);
  });

  it("rejects content that does not match the extension", () => {
    expect(videoContentMatchesExtension("clip.mp4", HTML)).toBe(false);
    expect(videoContentMatchesExtension("clip.mp4", MOV)).toBe(false);
    expect(videoContentMatchesExtension("clip.mov", MP4)).toBe(false);
    expect(videoContentMatchesExtension("clip.webm", Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))).toBe(false);
    expect(videoContentMatchesExtension("clip.webm", MP4)).toBe(false);
    expect(videoContentMatchesExtension("clip.mp4", Buffer.from("webm"))).toBe(false);
  });

  it("keeps raw signature helpers aligned with the local video wrapper", () => {
    expect(videoSignatureMatchesExtension("clip.mp4", MP4)).toBe(true);
    expect(videoSignatureMatchesExtension("clip.mp4", HTML)).toBe(false);
  });
});
