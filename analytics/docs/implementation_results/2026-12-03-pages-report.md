# Detailed Pages report

The analytics sidebar and overview Pages widget now open `/admin/analytics/pages`. The report searches all named paths before sorting and pagination. It supports substring, prefix and exact path matching, traffic filters, the shared period selection, view and visitor counts, and per-path history.

The admin API reads daily summaries and imports. High-cardinality native summaries retain their overflow paths in an attachment written with the same CouchDB revision. For older compacted summaries, retained raw visits can reconstruct the missing paths. Views from older summaries that have lost those details appear as an unidentified count.

Verification covered 527 distinct fixture paths, exact and prefix matching, pagination, daily visitor counts, filtered rankings, attachment reads and expired historical data. The layer suite passed 109 tests with two opt-in tests skipped.
