# Shared searchable multi-choice filters

Implemented one reusable control across six Courses filters and four Attendees filters.
The Categories compatibility wrapper also delegates to it. Compact neutral surfaces,
green selection states, visible labels, native checkboxes with 44px rows, count badges,
search, clear, keyboard focus, Escape and light dismissal follow the existing admin theme.

Backend queries support scalar and repeated values with OR within each field and AND
between fields. Both lists retain stable fetch keys, batched refreshes, localStorage and
pagination. Existing scalar preferences migrate to arrays. No extra CouchDB reads or
changes to stored records were introduced.

Verification: 66 tests passed across 13 files with COURSES_COUCHDB_TEST=1, including the
isolated CouchDB integration suite, UI interactions, array filtering and preference migration.
The paleologu-com production build passed. Browser visual review was not performed;
this is not a claim of passing the marketing-site taste skill's full visual gate.

## Live browser follow-up
Restarted the running Nuxt dev server to clear stale module/style references after the
component replacement and production build. Reproduced a second issue: restoring filters
on mount reused the SSR payload while Nuxt was still hydrating, showing unfiltered rows
under selected controls. `freshCoursesData` now serves that payload only for the initial
fetch, not manual/watch refreshes. Added a focused cache regression test.

Verified in the live browser at localhost:4130: both pages render, category text search
ignores diacritics, multiple categories and attendee participation types filter correctly,
popovers remain within the viewport, Escape closes, pagination returns 10 then 9 rows,
and saved filters/page restore the correct result set after full reload. Attendee gift +
guest selection returns 3 of 5 rows before and after reload. Cleared test selections.
Final browser snapshot reports no console errors or failed requests. All 67 tests across
14 files pass, including CouchDB integration. Dev server left running on port 4130.
