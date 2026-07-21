# Form Fragment Overview and Editing Design

**Date:** 2026-07-21

## Goal

Bring Form Fragments onto the same browse-first administration workflow as
Product Types. Administrators inspect a saved fragment and its dependencies
before explicitly choosing to edit it. New and edited fragments remain local
and unsaved until the administrator clicks the form-level save action.

This work retains the products layer's direct mutable-document model. It does
not introduce draft, publish, schema-version, preview, or rollback management.

## Interaction Model

The page has three mutually exclusive states:

1. **Overview:** a saved fragment is selected and displayed read-only.
2. **Editing:** an isolated copy of a saved fragment is open in the form.
3. **New:** a new unsaved fragment is open in the form.

After the workspace loads, the first saved fragment is selected automatically.
Selecting another list item changes only the read-only overview. It never opens
an editable copy. Editing begins only through **Edit fragment**.

While either an edited or new fragment is open, saved-fragment navigation and
the page-level **New fragment** action are disabled. The administrator must save
or cancel before changing context. Cancel discards the isolated working copy
and restores the selected saved fragment overview.

Saving writes the current fragment document directly and revision-safely. A
successful save selects the returned document and returns to overview mode.

## Page Layout

The admin page preserves the products layer's editorial workbench styling and
two-column layout.

### Saved Fragment List

The left panel contains a vertical list of saved fragments instead of a native
select control. Each item shows:

- fragment name;
- active or archived status;
- selected state through `aria-current` and the existing visual accent.

The panel includes explicit empty-state and editing-lock guidance.

### Fragment Overview

The right panel shows a read-only summary for the selected fragment:

- name;
- slug;
- status;
- visual category count;
- section count;
- field-placement count;
- Product Types that reference the fragment.

The dependency list names each referencing type so deletion constraints are
visible before the user begins editing. The overview includes an explicit
**Edit fragment** action.

### Fragment Editor

Editing and new-fragment states show:

- name input;
- slug input;
- active/archived status input;
- the existing `ProductFormBuilder` for categories, sections, and placements;
- form-local Save/Add, Cancel, and saved-document Delete actions;
- inline mutation errors.

For a new fragment, the slug follows name changes until the user customizes the
slug manually. Existing fragment slugs are not changed automatically when the
name changes.

## Component and State Boundaries

A dedicated `ProductFormFragmentEditor` owns fragment presentation and emits
intent events. It receives the current isolated working copy, selected saved
fragment, all saved fragments, field definitions, referencing Product Types,
mutation flags, and an error message. It does not fetch or persist data.

The fragments page owns orchestration:

- loading the products form workspace;
- selecting the first or preferred fragment;
- creating and cloning isolated working copies;
- save, cancel, and delete transitions;
- translating service errors for display.

Small pure workbench utilities implement selection, reactive-safe cloning,
summary calculation where useful, and the guard that prevents replacing an
active working copy. This mirrors the Product Types state boundary without
introducing a premature generic workbench abstraction.

The product schema store gains fragment save and delete actions so mutation
flags and local collections are updated consistently with Product Types.

## Persistence and Deletion Safety

Fragment saves continue through the canonical products form-management API and
overwrite the current CouchDB document using its revision.

Fragment deletion gains a canonical revision-aware DELETE route protected by
`products:forms:manage`. The server loads all Product Types and rejects deletion
when any type contains the fragment ID in `fragmentIds`. The rejection is
authoritative even if the browser has stale workspace data.

Deletion never modifies Product Types or removes references automatically. The
administrator must edit and save every referencing Product Type first. On a
successful delete, the store removes the fragment and the page selects the
first remaining saved fragment, or shows the empty state.

## Error Handling

- Save and delete errors remain on the editing surface without discarding the
  working copy.
- Server-side revision conflicts are displayed as mutation errors.
- Referenced-fragment deletion is rejected with a stable error identifying the
  fragment; the overview already lists the blocking Product Types.
- Busy mutation flags disable Save, Cancel, Delete, New, and list navigation as
  appropriate so overlapping state transitions cannot replace user input.

## Testing

Test-driven implementation will cover:

- automatic first-fragment selection and preferred-selection retention;
- vertical saved-fragment list and selected state;
- read-only overview metrics and referencing Product Type names;
- explicit edit intent without implicit cloning;
- reactive-safe isolated editing copies;
- new-fragment slug synchronization until manual customization;
- navigation and New action locking during editing or mutations;
- successful save/cancel/delete page transitions;
- service rejection when a Product Type references the fragment;
- revision validation, deletion success, API route presence, and capability
  protection;
- responsive component rendering and the existing products/orders regression
  suites.

## Scope Boundaries

This task does not change Product Type behavior, automatically re-materialize
types after a fragment save, cascade fragment deletion, create fragment
versions, or generalize the Product Types and Form Fragments editors into a
shared generic component.
