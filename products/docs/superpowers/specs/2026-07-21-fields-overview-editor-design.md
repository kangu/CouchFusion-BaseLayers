# Fields Overview Editor Design

**Date:** 2026-07-21

## Goal

Bring the Fields administration page into the same browse-first visual and
interaction system as Product Types and Form Fragments. Administrators inspect
a saved field before explicitly choosing to edit it. Renderer selection uses a
finite list of renderer IDs supported by the current consuming application,
and boolean controls remain comfortable and unambiguous on narrow screens.

This work retains direct mutable field documents. It does not introduce draft,
publish, version, preview, rollback, or field-deletion management.

## Interaction Model

The page has three mutually exclusive states:

1. **Overview:** a saved field is selected and displayed read-only.
2. **Editing:** an isolated copy of a saved field is open in the form.
3. **New:** a new unsaved field definition is open in the form.

After the workspace loads, the first saved field is selected automatically.
Selecting another list item changes only the read-only overview. Editing begins
only through **Edit field**.

While an edited or new field is open, saved-field navigation and the page-level
**New field** action are disabled. The administrator must save or cancel before
changing context. Save/Add and Cancel remain beside the field form rather than
in the page masthead.

A successful save selects the returned field and returns to overview mode.
Cancel discards the isolated working copy and restores the selected saved-field
overview. Inputs stay disabled for the entire save operation so late edits
cannot be lost when the response clears the working copy.

## Page Layout

The page uses the existing products editorial workbench language: warm paper
surfaces, black rules, orange proofing accents, serif display headings, compact
uppercase metadata, and a responsive two-column composition.

### Saved Field List

The left panel contains a vertical list of saved fields. Each item shows:

- label;
- value type;
- scope;
- stable key;
- selected state through `aria-current` and the orange accent rule.

The panel includes explicit empty-state and editing-lock guidance.

### Field Overview

The right panel displays:

- label;
- key;
- renderer label and stable ID;
- value type;
- scope;
- cardinality;
- status;
- Required state;
- Public state;
- description and help text when present.

The overview remains read-only and includes a single **Edit field** action.

### Field Editor

Editing and new-field states contain:

- label and key inputs;
- renderer dropdown;
- value type dropdown;
- cardinality dropdown;
- scope dropdown;
- status dropdown;
- description and help-text areas;
- Required and Public boolean controls;
- form-local Add/Save and Cancel actions;
- inline save errors.

This task does not add an option-list builder, default-value editor, renderer
compatibility inference, or automatic key regeneration.

## Renderer Options

A protected canonical GET endpoint returns the renderer IDs available to field
authors. It requires `products:forms:manage` and combines:

- the nine IDs from `bundledProductRendererIds`;
- trusted custom IDs from `runtimeConfig.products.rendererIds`.

The response is deduplicated and deterministic. The product schema store loads
the renderer list with the existing form-authoring workspace and passes it to
the field editor. The endpoint exposes renderer IDs only, not other runtime
configuration.

The editor maps bundled IDs to human-readable labels such as **Text**,
**Textarea**, **Number**, **Boolean**, **Select**, **Multi-select**, **Money**,
**Image**, and **SKU**. Custom renderers use a readable label derived from the
stable ID while still displaying that ID.

If an existing field contains a renderer ID that is no longer returned by the
endpoint, the dropdown includes its current value as an explicitly unavailable
option. This prevents a blank control and avoids silently replacing persisted
data. The administrator must choose an available renderer before saving.

## Boolean Controls and Mobile Behavior

Required and Public render as compact option rows rather than detached native
checkboxes. Each row is one label containing the checkbox, title, and short
description, so the complete surface is clickable and the control remains
adjacent to its text.

On wide screens the two rows sit side by side. On narrow screens they stack in
one column with at least a comfortable touch target, visible focus styling, and
no large gap between checkbox and label. Native checkboxes remain intact for
keyboard and assistive-technology behavior.

## Component and State Boundaries

A dedicated `ProductFieldEditor` owns presentation and emits intent events. It
receives the isolated working copy, selected saved field, saved-field list,
renderer IDs, mutation state, and an error message. It does not fetch or
persist data.

The Fields page owns orchestration:

- loading the form-authoring workspace;
- selecting the first or preferred field;
- creating and cloning isolated working copies;
- save and cancel transitions;
- translating request errors for display.

Small pure utilities own deterministic new-field construction, saved selection,
reactive-safe cloning, and the guard that prevents replacing unsaved work.

The product schema store owns renderer loading and field persistence. New
fields use the canonical POST route. Saved fields use a revision-aware PUT route
and update the local collection from the returned document.

## Error Handling

- A save error remains visible beside the form and does not discard the working
  copy.
- Saved-field revision conflicts return an actionable HTTP 409 response.
- Renderer options that fail to load fail the workspace load rather than
  presenting an empty renderer dropdown as valid.
- The server continues to validate that a renderer ID is non-empty. The saved
  form additionally requires the selected ID to be present in the available
  renderer list, except that obsolete current values remain visible until the
  administrator replaces them.
- Saving, list navigation, New, and every editable control respect the mutation
  lock.

## Testing

Test-driven implementation will cover:

- deterministic new-field construction;
- automatic first-field selection and preferred-selection retention;
- reactive-safe isolated editing copies;
- unsaved-work and mutation guards;
- vertical saved-field list and selected state;
- overview facts, boolean states, descriptions, and empty states;
- explicit edit behavior without implicit cloning;
- bundled, custom, deduplicated, and unavailable renderer options;
- renderer endpoint capability protection;
- canonical POST/PUT store behavior and failed-save cleanup;
- compact checkbox-label markup and mutation-disabled controls;
- save and cancel page transitions;
- responsive browser rendering and the full products/orders regression suites.

## Scope Boundaries

This task does not add field deletion, cascade or dependency management,
option-list editing, default-value editing, renderer compatibility inference,
automatic key generation, or changes to Product Types and Form Fragments.
