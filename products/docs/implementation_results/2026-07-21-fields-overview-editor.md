# Fields Overview Editor

**Completed:** 2026-07-21
**Branch:** `products-layer`

## Result

The Fields administration page now uses the products editorial workbench used
by Product Types and Form Fragments. Saved fields render as a vertical list,
the first saved field is selected automatically, and selection opens a
read-only overview. Editing begins only through **Edit field** and uses an
isolated working copy.

The overview reports label, key, renderer label and ID, value type, scope,
cardinality, status, Required/Public state, description, and help text.
Selecting another saved item changes only this overview; it does not implicitly
open an editable clone.

## Editing Workflow

- **New field** opens a local unsaved definition and shows a form-local
  **Add field** action.
- **Edit field** opens the selected saved definition in populated controls.
- Saved-list navigation and **New field** remain disabled while a working copy
  exists or a save is active.
- Every editor control, including Save and Cancel, remains disabled for the
  complete save request.
- Cancel discards the isolated copy and restores the appropriate saved-field
  overview.
- A successful Add/Save selects the returned field and returns to overview.
- Field deletion and any draft, publish, or version lifecycle remain outside
  this feature.

## Renderer Discovery and Revision Safety

`GET /api/admin/products/renderers` is protected by
`products:forms:manage`. It returns the nine bundled renderer IDs followed by
deduplicated trusted IDs from `runtimeConfig.products.rendererIds`.

The editor presents those IDs in a native dropdown with readable labels. A
saved renderer that is no longer available remains visible as an explicitly
**Unavailable** option, and Save remains disabled until an available renderer
is selected.

New fields use the canonical POST endpoint. Saved fields use the revision-aware
PUT endpoint. The schema administration service compares the submitted `_rev`
with the persisted document and normalizes a stale save to HTTP 409 with the
actionable message:

> This field changed; reload it before saving

Automated coverage verifies both the stale-revision rejection and its route
error normalization.

## Required and Public Controls

Required and Public are native checkboxes wrapped by their complete `<label>`
surface. The title and description stay next to the checkbox, so both the
visible copy and surrounding row toggle the input while retaining keyboard and
assistive-technology behavior.

The two option rows share a two-column layout on desktop and stack below 600px.
Browser measurement at a 390px viewport recorded 72.7px row heights and an
approximately 10.4px checkbox-to-copy gap. Document and body scroll widths both
remained 390px, with no horizontal overflow.

## Automated Verification

Focused field-workbench verification:

```bash
bunx vitest --config vitest.config.ts \
  products/tests/product-field-workbench.spec.ts \
  products/tests/product-field-editor-component.spec.ts \
  products/tests/product-renderer-options.spec.ts \
  products/tests/product-field-errors.spec.ts \
  products/tests/product-schema-store.spec.ts \
  products/tests/product-form-routes.spec.ts \
  products/tests/schema-admin-service.spec.ts
```

Result: **7 test files passed, 44 tests passed**.

Initial complete regression command:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
```

Result: **39 test files passed, 152 tests passed**, including the composed Nuxt
consumer production build. `git diff --check` also completed with no output.

## Authenticated Browser Verification

The live `with-ui-2` consumer at
`http://localhost:6018/admin/products/fields` composes the local Orders and
Products layers. Its existing authenticated browser session returned:

- fields endpoint: HTTP 200 with an empty saved-field collection;
- renderer endpoint: HTTP 200 with all nine bundled renderer IDs;
- the expected explicit empty list and no-selection states.

Because this consumer contained no saved fields and the feature intentionally
has no field-deletion endpoint, overview/edit/save behavior was exercised in
the live compiled page with temporary in-memory Pinia fixtures and a delayed
in-memory save action. This avoided persistent QA data while retaining the
actual page, component, routing, reactivity, and responsive CSS. The browser
pass observed:

- automatic first-field selection with `aria-current="true"`;
- list selection changing only the read-only summary;
- explicit Edit opening populated controls without changing saved-list copy;
- New/list locking during editing and complete control locking during save;
- all nine bundled renderer options plus a configured custom fixture;
- an obsolete renderer marked unavailable with Save disabled until replaced;
- full-label Required toggling and adjacent checkbox/copy layout;
- Save returning to the updated selected overview;
- Cancel discarding changes and restoring overview;
- form-local **Add field** for a new definition;
- readable desktop and 390px layouts without horizontal overflow;
- zero JavaScript page errors or console errors during the fixture interactions.

Screenshots were captured at:

- `/Users/radu/.dev-browser/tmp/fields-desktop-overview-fixture.png`
- `/Users/radu/.dev-browser/tmp/fields-mobile-new-fixture.png`

The consumer was fully reloaded afterward. The real empty collection and
renderer response were restored, confirming that no Product field was written
and no cleanup was required.

The final live reload had no JavaScript page exception, but did report three
consumer Content-layer font-resource 404s:

- `/api/content/fonts/active/sans-400-normal.woff2`
- `/api/content/fonts/active/sans-700-normal.woff2`
- `/api/content/fonts/preload`

These requests are outside the Products layer. They are recorded here rather
than representing the browser console as completely clean.
