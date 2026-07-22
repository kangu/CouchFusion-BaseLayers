# Fields Sticky Actions Design

**Date:** 2026-07-22  
**Status:** Superseded by runtime verification

> Runtime inspection confirmed that the existing action group is reachable by
> normal page scrolling and is not clipped by an ancestor. The user accepted
> that behavior, so the sticky treatment described below was not shipped.

## Problem

The Fields editor already renders its form-local **Add field**/**Save field** and
**Cancel editing** actions, but they appear after the complete form. Long
description and help-text controls push the actions below the initial viewport,
making the editor look as though it has no save action.

## Design

Keep the existing single action group and make it sticky at the bottom of the
visible editor while a field working copy is open. The action group remains
inside `ProductFieldEditor`, so it stays clearly associated with the form and
continues to emit the existing `save` and `cancel` events.

The sticky surface will:

- remain visible while the long field form scrolls;
- use an opaque editorial-paper background so controls do not overlap form text;
- preserve the existing top divider and action order;
- include bottom/inline padding and a sufficiently high stacking level;
- keep the current disabled and saving states;
- stack Save and Cancel as full-width controls at the existing mobile breakpoint;
- avoid duplicate action buttons and avoid moving persistence into the page
  masthead.

## Testing

Add a component regression test that pins the action group to a stable test ID
and verifies it contains the form-local Save/Add and Cancel controls. Add a
source/style assertion for sticky positioning, bottom anchoring, opaque
background, and mobile stacking. Run the focused field editor suite, then the
Products and Orders regression suites including the composed consumer build.

Verify the authenticated Fields page at desktop and mobile widths. Confirm the
action bar remains visible while the form is scrolled and that Save/Cancel still
perform the existing state transitions without horizontal overflow.
