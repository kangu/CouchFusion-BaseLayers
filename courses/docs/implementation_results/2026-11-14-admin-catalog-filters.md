# Admin catalog overview and filtering

Added course lector names, edition start/end date-times, distinct teaching dates, format,
publication state and category/audience metadata. Added debounced accent-insensitive fuzzy
search, lector/category/status/audience/mode/schedule/date/day-range filters, reset, eight
sorting choices, result counts and numbered pagination. Filters/sorting run over the complete
projected catalog before pagination. Schedule filters select the same matching edition.

Added private /api/admin/courses/catalog/table and projected admin_overview CouchDB index.
No private lesson, meeting, enrollment or payment data appears in the overview. Admin guard
and no-store wrapper retained. Search has a documented 10,000 projected-record ceiling with
explicit error rather than silently returning incomplete results.

Validation: 39 tests passed including actual CouchDB view projection, fuzzy typo/diacritic
matching, complete-catalog pagination, edition matching, timezone/day counting, input validation
and UI filter/reset interactions. Production build and 8 runtime smoke checks pass.
Local persisted catalog check: 19 courses, 59 lectors, 13 courses linked to lectors, no scheduled
editions; typo search paleolgu returns six courses. No dates or capacities invented.

Modern Web Guidance responsive-table: semantic table with row/column headers, keyboard-scrollable
named region, sticky header/title column and readable horizontal overflow. No browser visual
verification performed for this turn. Dev server remains running with HMR.
