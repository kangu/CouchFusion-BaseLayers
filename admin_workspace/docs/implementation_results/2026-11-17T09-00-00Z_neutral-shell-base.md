# Neutral shell base (no orange flash on hard refresh)

## Problem
On a hard refresh of `/admin/**` the profile avatar (top right) briefly showed the classic orange gradient before the Ledger theme took over. The shell markup hard-coded classic orange utilities and `ledger.css` repainted them afterwards, so any gap between first paint and the stylesheet showed the classic look.

## Change
- `app/layouts/admin-workspace.vue`: orange utilities (collapse-toggle hover, focus rings, avatar gradient, profile-menu icon) moved out of the markup into two complete class sets, `NEUTRAL_ACCENT` (used for Ledger) and `CLASSIC_ACCENT` (used when `themeClass`/`theme: "classic"`). Markup binds `accent.*`.
- `app/components/SidebarNavigation.vue`: mobile active link uses `mobileActiveClass` (neutral for Ledger, orange for classic) instead of fixed orange utilities.
- `app/assets/css/ledger.css`: dropped the avatar `background-image: none` / `box-shadow: none` resets, which only existed to undo the orange gradient.

## Behaviour
- Ledger (default, e.g. radustanciu): renders neutral greys from first paint; `ledger.css` only adds tokens (blue-soft avatar, canvas, radii).
- Classic apps (gas-maintenance and others with `themeClass`): unchanged look.

## Verification
Static only: no build/lint run (app rules), and no authenticated admin session was available to reload `/admin` in a browser. The remaining gray-to-blue-soft avatar change on first paint is expected and low contrast.
