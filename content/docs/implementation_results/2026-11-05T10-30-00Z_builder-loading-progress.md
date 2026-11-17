# Builder loading progress in dev (2026-11-05)

## Why the first open is slow

In `nuxt dev`, Vite serves every source file as its own module. On radustanciu the builder loads about 700 modules (about 11 MB). Even with the dev server warm and the browser cache empty, that took 9.7 s over the tailnet. The first open after a dev start is slower still, because Vite also has to compile each module the first time it is requested.

While the modules load, the page shows only its server-rendered HTML. The preview pane fell through to "Unable to determine preview URL…", because `isClientReady` is still false. That looked like a configuration error, but it is only a loading state.

## What changed

- `runtime/dev-preload/client.js` (dev only, inlined at the top of `<head>`): on the builder (`/builder/…`, `/k/…`, but not its `?inline-preview` frame) it adds a fixed overlay outside the Vue app.
  - It shows "Loading the editor…", a bar and "N of ~M files · X s".
  - M is the module list this page loaded last time, from the existing preload store, so it survives dev restarts. Without a list it shows a running count with a moving bar.
  - Module loads are counted with a `PerformanceObserver`, using the same rules as the preload list.
  - After 20 s with no new files it says "Still loading…" and suggests reloading or checking the dev log. A Hide button removes it.
- `InlineLiveEditor.vue`: on mount it sets `window.__cfBuilderReady` and dispatches `cf:builder-ready`, which fades the overlay out. Until mount, the preview pane says "Loading the editor…". The "Unable to determine preview URL" message now only appears once the editor has loaded and really has no URL.
- Production is unaffected: the script is only injected by `nuxt dev`, and the event is harmless without it.

## Tests

`tests/runtime/dev-preload-progress.spec.ts` (jsdom, 4 tests) covers:

- the overlay with the expected count, and removal on `cf:builder-ready`
- the running count when there is no list, and the Hide button
- the "Still loading…" message after 20 s
- no overlay on site pages, the inline preview, or once the editor is ready

The existing `tests/server/dev-module-preload.spec.ts` (9 tests) still passes.

## Shipped (2026-11-06)

- Layers `fdba760`, pushed to git2 together with the earlier unpushed `fd36c62` (opt-in lazy hydration; radustanciu does not opt in). Pulled on hydra1 through the control plane (fetch + fast-forward pull).
- hydra1 dev was restarted through the control plane (ready after 30 s). The served HTML includes the overlay script. Production was untouched (active since 2026-11-03 11:22, HTTP 200).
- Not yet seen in a browser: the builder needs a signed-in session (it answers 404 when signed out), and Canary was not connected for remote debugging.
