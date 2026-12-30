import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEvent } from "h3";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contentHarness } from "../../../_tests/setup/content";
import {
  seedAdminUser,
  seedAuthorUser,
  seedUserWithRoles,
} from "../../../_tests/fixtures/auth";
import type { CouchTestHarness } from "../../../_tests/utils/couchdb";
import imagesGet from "../../server/api/content/local-images/index.get";
import imagesPost from "../../server/api/content/local-images/index.post";
import imagesDelete from "../../server/api/content/local-images/index.delete";
import videosGet from "../../server/api/content/local-videos/index.get";
import videosPost from "../../server/api/content/local-videos/index.post";
import { MAX_LOCAL_IMAGE_BYTES } from "../../server/utils/local-images";
import { MAX_LOCAL_VIDEO_BYTES } from "../../server/utils/local-videos";

const BOUNDARY = "----mindarchy-upload-boundary";
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("payload", "utf8"),
]);

const MP4 = (() => {
  const box = Buffer.alloc(24);
  box.writeUInt32BE(box.length, 0);
  box.write("ftyp", 4, "latin1");
  box.write("isom", 8, "latin1");
  box.writeUInt32BE(0, 12);
  box.write("isom", 16, "latin1");
  box.write("mp42", 20, "latin1");
  return box;
})();

const HTML = Buffer.from("<html><script>alert(1)</script></html>", "utf8");

const resetHarness = async (harness: CouchTestHarness) => {
  await harness.teardown();
  const { loginPrefix } = await harness.setup();
  vi.stubGlobal("useRuntimeConfig", () => ({ dbLoginPrefix: loginPrefix }));
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const buildMultipart = (
  filename: string,
  data: Buffer,
  contentType = "application/octet-stream",
) => {
  return Buffer.concat([
    Buffer.from(
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
      "utf8",
    ),
    data,
    Buffer.from(`\r\n--${BOUNDARY}--\r\n`, "utf8"),
  ]);
};

interface CreateEventOptions {
  method?: string;
  path?: string;
  query?: Record<string, unknown>;
  body?: Buffer;
  headers?: Record<string, string>;
}

const createMockEvent = (options: CreateEventOptions = {}) => {
  const method = options.method ?? "GET";
  const path = options.path ?? "/api/content/local-images";
  const url = new URL(`http://localhost${path}`);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  const headers = Object.fromEntries(
    Object.entries(options.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const socket = new Socket();
  const req = new IncomingMessage(socket);
  req.method = method;
  req.url = `${url.pathname}${url.search}`;
  req.headers = headers;
  if (options.body !== undefined) {
    if (!headers["content-type"]) {
      headers["content-type"] = `multipart/form-data; boundary=${BOUNDARY}`;
    }
    if (!headers["content-length"]) {
      headers["content-length"] = String(options.body.length);
    }
    req.body = options.body;
  }
  const res = new ServerResponse(req);
  res.on("finish", () => socket.destroy());
  res.on("close", () => socket.destroy());
  const event = createEvent(req, res);
  event.context = {};
  return event;
};

const uploadHeaders = () => ({
  "content-type": `multipart/form-data; boundary=${BOUNDARY}`,
});

const cookieFrom = (user: { setCookie?: string | null }) =>
  user.setCookie?.split(";")[0] ?? "";

const listFiles = async (dir: string) => {
  try {
    return await readdir(dir);
  } catch (error: any) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
};

let tempDir = "";

describe("local media route authorization", () => {
  beforeEach(async () => {
    await resetHarness(contentHarness);
    tempDir = await mkdtemp(join(tmpdir(), "mindarchy-local-media-"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(process, "cwd").mockReturnValue(tempDir);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("rejects anonymous callers, readers and other sites’ editors on all five media routes", async () => {
    const author = await seedAuthorUser(contentHarness);
    const otherEditor = await seedUserWithRoles(contentHarness, ["editor"], {
      username: `other-${contentHarness.loginPrefix}-writer`,
    });
    const cookies = [undefined, cookieFrom(author), cookieFrom(otherEditor)];

    for (const cookie of cookies) {
      const headers = cookie ? { cookie } : {};

      await expect(imagesGet(createMockEvent({ headers }))).rejects.toMatchObject({
        statusCode: 404,
      });
      await expect(
        imagesPost(
          createMockEvent({
            method: "POST",
            body: buildMultipart("photo.png", PNG, "image/png"),
            headers: { ...headers, ...uploadHeaders() },
          }),
        ),
      ).rejects.toMatchObject({ statusCode: 404 });
      await expect(
        imagesDelete(createMockEvent({ method: "DELETE", headers })),
      ).rejects.toMatchObject({ statusCode: 404 });
      await expect(videosGet(createMockEvent({ headers }))).rejects.toMatchObject({
        statusCode: 404,
      });
      await expect(
        videosPost(
          createMockEvent({
            method: "POST",
            body: buildMultipart("clip.mp4", MP4, "video/mp4"),
            headers: { ...headers, ...uploadHeaders() },
          }),
        ),
      ).rejects.toMatchObject({ statusCode: 404 });
    }

    expect(await listFiles(join(tempDir, "public/images"))).toEqual([]);
    expect(await listFiles(join(tempDir, "public/videos"))).toEqual([]);
  });

  it.each(["editor", "admin"] as const)(
    "allows %s sessions on all five media routes",
    async (role) => {
      const user =
        role === "admin"
          ? await seedAdminUser(contentHarness)
          : await seedUserWithRoles(contentHarness, ["editor"]);
      const cookie = cookieFrom(user);
      const headers = { cookie };

      const imagesResponse = await imagesGet(createMockEvent({ headers }));
      expect(imagesResponse.success).toBe(true);
      expect(imagesResponse.images).toEqual([]);

      const imageUpload = await imagesPost(
        createMockEvent({
          method: "POST",
          body: buildMultipart("photo.png", PNG, "image/png"),
          headers: { ...headers, ...uploadHeaders() },
        }),
      );
      expect(imageUpload.success).toBe(true);
      expect(imageUpload.image.name).toBe("photo.png");
      expect((await stat(join(tempDir, "public/images/photo.png"))).size).toBe(PNG.length);

      const deleteResponse = await imagesDelete(
        createMockEvent({
          method: "DELETE",
          query: { path: imageUpload.image.filePath },
          headers,
        }),
      );
      expect(deleteResponse.success).toBe(true);
      expect(await listFiles(join(tempDir, "public/images"))).toEqual([]);

      const videosResponse = await videosGet(createMockEvent({ headers }));
      expect(videosResponse.success).toBe(true);

      const videoUpload = await videosPost(
        createMockEvent({
          method: "POST",
          body: buildMultipart("clip.mp4", MP4, "video/mp4"),
          headers: { ...headers, ...uploadHeaders() },
        }),
      );
      expect(videoUpload.success).toBe(true);
      expect(videoUpload.video.type).toBe("video/mp4");
      expect((await stat(join(tempDir, "public/videos/clip.mp4"))).size).toBe(MP4.length);
    },
  );
});

describe("local media upload validation", () => {
  beforeEach(async () => {
    await resetHarness(contentHarness);
    tempDir = await mkdtemp(join(tmpdir(), "mindarchy-local-media-"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(process, "cwd").mockReturnValue(tempDir);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  const editorHeaders = async () => {
    const editor = await seedUserWithRoles(contentHarness, ["editor"]);
    return { cookie: cookieFrom(editor) };
  };

  it("rejects SVG uploads even for editors", async () => {
    const headers = await editorHeaders();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

    await expect(
      imagesPost(
        createMockEvent({
          method: "POST",
          body: buildMultipart("logo.svg", svg, "image/svg+xml"),
          headers: { ...headers, ...uploadHeaders() },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 400, statusMessage: "Unsupported image type" });

    expect(await listFiles(join(tempDir, "public/images"))).toEqual([]);
  });

  it("rejects image uploads whose bytes do not match the extension", async () => {
    const headers = await editorHeaders();

    await expect(
      imagesPost(
        createMockEvent({
          method: "POST",
          body: buildMultipart("evil.png", HTML, "image/png"),
          headers: { ...headers, ...uploadHeaders() },
        }),
      ),
    ).rejects.toMatchObject({
      statusCode: 400,
      statusMessage: "File content does not match the image type",
    });

    expect(await listFiles(join(tempDir, "public/images"))).toEqual([]);
  });

  it("rejects video uploads whose bytes do not match the extension", async () => {
    const headers = await editorHeaders();

    await expect(
      videosPost(
        createMockEvent({
          method: "POST",
          body: buildMultipart("evil.mp4", HTML, "video/mp4"),
          headers: { ...headers, ...uploadHeaders() },
        }),
      ),
    ).rejects.toMatchObject({
      statusCode: 400,
      statusMessage: "File content does not match the video type",
    });

    expect(await listFiles(join(tempDir, "public/videos"))).toEqual([]);
  });

  it("rejects an image declared over the upload limit before buffering", async () => {
    const headers = await editorHeaders();

    await expect(
      imagesPost(
        createMockEvent({
          method: "POST",
          body: buildMultipart("big.png", PNG, "image/png"),
          headers: {
            ...headers,
            ...uploadHeaders(),
            "content-length": String(
              MAX_LOCAL_IMAGE_BYTES + MULTIPART_OVERHEAD_BYTES + 1,
            ),
          },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 413 });

    expect(await listFiles(join(tempDir, "public/images"))).toEqual([]);
  });

  it("rejects an image part that exceeds the file limit", async () => {
    const headers = await editorHeaders();
    const oversized = Buffer.alloc(MAX_LOCAL_IMAGE_BYTES + 1, 0x41);

    await expect(
      imagesPost(
        createMockEvent({
          method: "POST",
          body: buildMultipart("big.png", oversized, "image/png"),
          headers: { ...headers, ...uploadHeaders() },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 413 });

    expect(await listFiles(join(tempDir, "public/images"))).toEqual([]);
  });

  it("rejects a video declared over the upload limit before buffering", async () => {
    const headers = await editorHeaders();

    await expect(
      videosPost(
        createMockEvent({
          method: "POST",
          body: buildMultipart("big.mp4", MP4, "video/mp4"),
          headers: {
            ...headers,
            ...uploadHeaders(),
            "content-length": String(
              MAX_LOCAL_VIDEO_BYTES + MULTIPART_OVERHEAD_BYTES + 1,
            ),
          },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 413 });

    expect(await listFiles(join(tempDir, "public/videos"))).toEqual([]);
  });
});
