# Fields Save Action Scroll Verification

**Date:** 2026-07-22
**Branch:** `products-layer`

## Result

The Fields editor already renders its form-local **Add field**/**Save field**
and **Cancel editing** controls after the complete field form. The screenshot
showed the controls below the initial viewport, but authenticated runtime
inspection confirmed that they are reachable through normal document
scrolling. The user accepted the existing scroll behavior, so no sticky or
duplicated action bar was shipped.

## Runtime Evidence

The local consumer at `http://localhost:6018/admin/products/fields` was opened
in an authenticated browser session at a `1440 × 900` viewport. A new local,
unsaved field was created without writing backend data.

- The action group was present and contained **Add field** and
  **Cancel editing**.
- The action group had no clipping ancestor; its ancestors used visible
  overflow except the admin content container's normal `overflow-y: auto`.
- The document measured `1202px` tall against a `900px` viewport.
- Normal scrolling reached `302.5px` and placed the complete action group at
  `y=752.59px` with a height of `75.59px`, fully inside the viewport.
- Document and body widths remained equal to the `1440px` viewport, so the
  flow introduced no horizontal overflow.
- No field was saved. The temporary local working copy was browser-only.

## Decision

Keep the existing single form-local action group at the end of the field form.
Do not introduce sticky, fixed, duplicated, or masthead-level save controls.
The proposed sticky design and plan are retained in the documentation with a
superseded outcome for traceability.
