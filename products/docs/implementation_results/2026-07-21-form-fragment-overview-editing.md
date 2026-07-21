# Form Fragment Overview and Editing

**Completed:** 2026-07-21  
**Branch:** `products-layer`

## Result

Form Fragments now uses the same browse-first interaction model as Product
Types. The page automatically selects the first saved fragment for inspection,
renders saved fragments as a vertical item list, and keeps the selected
fragment read-only until **Edit fragment** is clicked.

The overview displays the fragment name, slug, status, category count, section
count, field-placement count, and every Product Type that references the
fragment. This makes the fragment's structure and deletion dependencies visible
before editing.

## Editing Workflow

- **New fragment** opens an unsaved working copy.
- A new fragment slug follows name changes until the slug is customized.
- **Edit fragment** creates a reactive-safe isolated copy of the selected saved
  document.
- Save/Add, Cancel, and Delete remain beside the editable form.
- Saved-list navigation and **New fragment** are disabled while a working copy
  or mutation is active.
- Saving writes the current document directly; no draft, publish, version,
  preview, or rollback lifecycle was added.
- A successful save returns to the selected fragment overview.
- Cancel discards the working copy and returns to overview mode.

## Persistence and Delete Safety

The product schema store now creates fragments through POST, updates saved
fragments through revision-aware PUT, and deletes through the canonical DELETE
route. Both saved-fragment mutation routes use `products:forms:manage`.

The schema admin service rejects deletion when:

- the fragment does not exist;
- the supplied revision is stale;
- any Product Type includes the fragment ID in `fragmentIds`.

The reference lookup fails closed: an unavailable Product Type view aborts the
deletion instead of being interpreted as an empty dependency list. Saved
fragment updates also validate the expected revision before writing.

Deletion never cascades into Product Types. The DELETE route maps service
failures into actionable HTTP errors. A referenced fragment reports:

> Remove this fragment from its product types before deleting it

## Added Test Coverage

- deterministic fragment construction and slug normalization;
- selection fallback and preferred selection;
- reactive-safe editing clones;
- unsaved-work and mutation navigation guards;
- fragment list, empty state, overview metrics, and dependency names;
- explicit edit behavior and dynamic new-fragment slugs;
- canonical store POST, PUT, and DELETE requests;
- store mutation cleanup after request failures;
- revision-safe deletion and Product Type reference blocking;
- actionable deletion error normalization;
- actionable stale-save conflict normalization;
- fail-closed Product Type reference lookup;
- input and form-builder locking during active mutations;
- route exports and form-management capabilities.

## Verification

Final automated verification command:

```bash
bunx vitest --config vitest.config.ts products/tests orders/tests
```

Result: **35 test files passed, 128 tests passed**, including the composed Nuxt
consumer production build.

`git diff --check` completed with no errors.

Authenticated browser verification at
`http://localhost:6018/admin/products/fragments` confirmed:

- the empty state and New fragment transition;
- name-driven slug updates and manual slug preservation;
- disabled New/list navigation during editing;
- successful save into the vertical list and read-only summary;
- explicit Edit with populated fragment values;
- accurate Product Type reference display;
- server-blocked deletion while referenced;
- the actionable 409 conflict message remains visible without discarding the
  working copy;
- successful cleanup deletion after removing the Product Type reference;
- no page errors during reload and interaction.

The desktop overview screenshot is available at
`/Users/radu/.dev-browser/tmp/form-fragment-overview.png`. All temporary QA
fragment and Product Type documents were removed after verification.
