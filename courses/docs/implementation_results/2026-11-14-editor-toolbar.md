# Integrated rich-text toolbar

Joined the shared content editor's formatting controls and editing surface in one bordered
frame. The toolbar uses a muted background, shared divider, compact grouped controls,
separators and visible pressed states. Paleologu's broad form button styles are overridden
specifically for editor controls. Touch devices retain 44px targets.

Added toolbar/group semantics, descriptive accessible button names, aria-pressed toggles,
and native focusgroup with an arrow-key/Home/End roving-tabindex fallback. Disabled actions
remain reachable but cannot execute. Keyboard tests cover one tab stop and navigation.

Validation: 9 focused editor/UI tests pass; git diff --check passes. No browser visual check
performed. Dev server remains running; HMR applies these component/CSS changes.

Modern Web Guidance toolbar: one tab stop with native focusgroup where supported, fallback
elsewhere, preserving keyboard access and compact visual grouping.
