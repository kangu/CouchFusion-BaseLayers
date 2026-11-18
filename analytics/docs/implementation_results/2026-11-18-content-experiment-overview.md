# Named A/B scenarios in Analytics

The overview reads scenario names and frozen goals from the Content registry. Select A, B or both to filter the traffic dashboard. Both arm rows remain visible, including a zero for an arm without exposures. The URL carries the run ID and variant alongside the existing range and filters.

At ingestion, first-party pageviews and events can carry up to eight verified run-specific browser assignments. The exposure event must match the signed run and arm. The browser's bounded send timestamp preserves event order when delivery is delayed. The report counts exposed browsers and credits each browser's first qualifying goal through period end, within seven days of assignment.

Replay tests cover both arms, zero traffic, duplicate exposures and goals, forged markers, pre-exposure events, reversed delivery, changing daily visitor hashes, path goals and geographic filters. Ingestion tests cover signed cookies, clock skew, edited cookies, DNT, GPC and cross-origin exclusion.
