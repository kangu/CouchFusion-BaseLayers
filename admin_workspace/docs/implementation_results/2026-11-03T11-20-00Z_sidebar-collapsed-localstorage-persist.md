# Persist sidebar collapsed state in localStorage

Date: 2026-11-03T11-20-00Z

## Problem

Collapsing the admin sidebar and refreshing produced an expanded sidebar with no labels. The collapsed/expanded preference also needed to survive a reload for every app that composes the `admin_workspace` layer (verified on `apps/radustanciu` at `/admin`).

## Root cause

The layout used three sources at once: `localStorage`, a mirrored cookie, and a pre-paint `<html>` class. Two bugs compounded:

1. `useCookie` decodes cookie values with `destr`, so `"true"` is returned as boolean `true`. The code compared it against the string `"true"` (`sidebarCollapsedCookie.value === "true"`), so SSR always resolved the preference to `false` even when the cookie said collapsed.
2. The initial `ref` then differed between server (`false`, expanded) and client (`true` from `localStorage`, collapsed). Vue hydration in dev reports class mismatches as check-only and does not rectify them, so the DOM kept the server's `lg:w-64` shell while hydration removed the labels rendered by `v-if="!isCollapsed"` — the reported "expanded with no labels" state.

## Fix

`app/layouts/admin-workspace.vue` now has one source of truth and no SSR/client divergence:

- Removed the cookie entirely; `localStorage` key `adminWorkspace.sidebarCollapsed` is the only store.
- `readSidebarCollapsedPreference()` returns `false` during SSR and `sidebarCollapsed` always starts as `false`, so the server and the first client render match and hydration is clean.
- `onMounted` applies the stored preference, then removes the pre-paint class after `nextTick`.
- The head script only adds `aw-sidebar-precollapsed` when `document.readyState === 'loading'`, so it runs once for the initial document and cannot re-add the class (after `onMounted` removed it) during client-side navigation into the layout.
- Toggle persists to `localStorage` in a `try/catch`; the aria-label/title now share `sidebarToggleLabel`.

The layout is the shared layer layout, so every consumer inherits the fix (`apps/gas-maintenance`, `apps/nuxt-app-starter`, `apps/ping-pong-events`, `apps/radustanciu`). `apps/kids-store` and `apps/cf-cloud` define their own `admin-workspace` layouts and do not extend this layer, so they are unaffected.

## Verification

Playwright against `http://localhost:7833/admin` (logged in through `POST /api/login-with-password`), desktop viewport:

1. Fresh visit: expanded, 5 labels, `localStorage=false`.
2. Collapse: 72 px sidebar, 0 labels, `localStorage=true`.
3. Reload: still collapsed with 0 labels.
4. Expand: 249 px sidebar, 5 labels back, `localStorage=false`.
5. Reload: stays expanded with labels.
6. Collapsed hover still shows the tooltip (`Dashboard`).
7. No `Hydration class mismatch` warnings.
8. Hard load with a seeded collapsed value: `aw-sidebar-precollapsed` present before hydration, removed after mount.
9. Client-side navigation from `/` into `/admin`: no lingering `aw-sidebar-precollapsed`, state preserved.
10. Mobile panel still renders all labels while the desktop preference is collapsed.
11. Unauthenticated SSR request returns 200 and emits only the storage-based head script.
