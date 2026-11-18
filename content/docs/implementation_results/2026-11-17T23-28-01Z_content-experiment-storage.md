# Content experiment storage and management API

## Initial Prompt

Provide page- and locale-scoped experiments in the content workbench. Support two frozen bodies, optional alternate heading copy, an optional analytics goal, and a registry for reporting on stopped runs.

## Plan

Use the existing content editor guard, page locale and access helpers, nested experiment documents in the app's content database, and CouchDB revisions for competing saves. Exercise the lifecycle against a disposable CouchDB database.

## Proposed Next Steps

None.

## Implementation Summary

- Authenticated editors can read and update a page's experiment at `/api/content/experiment`. Updates to an existing slot require its last returned `rev`. A conflicting save returns HTTP 409.
- A launch stores the two localized body snapshots under a new run ID, then activates the run with a revision-checked slot update. IDs and bodies sit outside the page view. A saved draft stays out of reports. Pausing preserves run history and allows another launch with fresh bodies.
- An optional copy change replaces exactly one literal text node or recognized copy prop in B. Selecting the same page for both arms also supports an A/A check. Neither operation writes to the source pages.
- A goal ID is resolved through the site's authenticated analytics API at launch. The run retains the goal's ID, name, predicate and site ID. The analytics registry checks read permission through that same API and returns run metadata without bodies.
- Delivery checks live publication, route access, redirects, and availability of the selected locale for both pages, and confirms the slot revision as it reads the frozen snapshot.
- Run `cd layers && bunx vitest --config vitest.config.ts content/tests/content-experiments.spec.ts --run`. All five tests passed against disposable CouchDB data. Running the same command with the existing page API and route-access suites passed all 37 tests.

## Public HTML cache policy, November 18

Verified on localhost that the untested projects page retained its normal response headers, the experiment-routed homepage returned private, no-store, and the delivery API stayed private for both. All 10 content experiment lifecycle tests passed. Cloudflare zone settings were outside this local check. See the [deployment guidance](../builder-ab-testing.md#enabling-public-delivery-in-another-app) for HTML cache rules and launch-time purging.
