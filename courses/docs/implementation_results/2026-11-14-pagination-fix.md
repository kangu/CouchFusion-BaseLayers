# Catalog pagination request race fixed

Reproduced the reported error in the authenticated browser by selecting 10 rows per page.
Nuxt 4.1.2 useFetch derived a reactive async-data key from query parameters while also watching
fetch options. Both paths initiated requests using the same abort controller; cancellation
from one async-data key surfaced as an error on another, clearing the table.

The list now uses one explicit stable key, watch:false, and a single post-flush query watcher.
Filter/page-size reset mutations coalesce into one refresh. Successful results remain visible
while loading or after a genuine error; internal request URLs are not displayed to users.

Added first/previous/numbered/next/last controls, aria-current, labeled pagination navigation,
page windows with ellipses, correct disabled boundaries, loading guards, and visible row range.

Verification: 43 tests pass including actual CouchDB, batched refresh regression and page-window
cases. Production build passed. Authenticated browser reproduced the original failure, then
confirmed 10 rows on page1, 9 on page2, and rapid20→10→50 switching yielding19 rows/page1 without
errors. Existing server remains running. No course content changed.

Modern Web Guidance searched for pagination navigation; no matching pagination guide found.
Used native buttons/nav semantics and current-page state without unrelated navigation patterns.
