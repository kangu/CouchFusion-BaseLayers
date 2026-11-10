# CouchDB bulk document partial-failure validation

Date: 2026-07-19

`bulkDocs` now validates every result returned by `_bulk_docs` and throws a document-addressable error when CouchDB returns a per-document conflict/failure inside an otherwise successful HTTP response. The exported `assertBulkDocsSuccess` helper is directly regression-tested by the products layer.

This prevents catalog, migration, and checkout callers from reporting success after a partial bulk write. Callers may retry or compensate based on their operation; successful documents remain discoverable through their normal revision-aware recovery paths.
