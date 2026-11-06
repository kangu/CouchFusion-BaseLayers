// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Same substitution as buildClientScript (which resolves its path through file URLs, which
// jsdom's URL does not support).
const script = readFileSync(resolve(__dirname, "../../runtime/dev-preload/client.js"), "utf8").replace(
  "__CF_DEV_PRELOAD_OPTIONS__",
  JSON.stringify({ base: "/", prefix: "/_nuxt/" }),
);

function runAt(path: string, urls: string[] = []) {
  window.history.replaceState({}, "", path);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ urls }) })));
  new Function(script)();
}

const overlay = () => document.getElementById("cf-dev-loading");

describe("builder loading progress (dev preload script)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    delete (window as any).__cfBuilderReady;
    document.getElementById("cf-dev-loading")?.remove();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows on the builder with last time's file count and goes when the editor is ready", async () => {
    runAt("/builder/", ["/_nuxt/a.js", "/_nuxt/b.js", "/_nuxt/c.js"]);
    expect(overlay()).not.toBeNull();
    expect(overlay()!.textContent).toContain("Loading the editor");
    await vi.advanceTimersByTimeAsync(600);
    expect(overlay()!.querySelector(".cfdl-count")!.textContent).toMatch(/of ~3 files/);
    window.dispatchEvent(new Event("cf:builder-ready"));
    await vi.advanceTimersByTimeAsync(300);
    expect(overlay()).toBeNull();
  });

  it("counts without a total the first time and can be hidden", async () => {
    runAt("/builder/about");
    await vi.advanceTimersByTimeAsync(600);
    expect(overlay()!.classList.contains("cfdl-unknown")).toBe(true);
    expect(overlay()!.querySelector(".cfdl-count")!.textContent).toMatch(/files loaded/);
    (overlay()!.querySelector("button") as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(10);
    expect(overlay()).toBeNull();
  });

  it("says so when nothing new arrives for a while", async () => {
    runAt("/builder/");
    await vi.advanceTimersByTimeAsync(21000);
    expect(overlay()!.textContent).toContain("Still loading");
  });

  it("stays off site pages, the inline preview, and once the editor is ready", () => {
    runAt("/about");
    expect(overlay()).toBeNull();
    runAt("/builder/?inline-preview=1");
    expect(overlay()).toBeNull();
    (window as any).__cfBuilderReady = true;
    runAt("/builder/");
    expect(overlay()).toBeNull();
  });
});
