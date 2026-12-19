# Dashboard period preference

The shared analytics admin dashboard stores the selected preset or custom date range in localStorage for the current analytics site. Every dashboard using the shared state restores the preference before it requests metrics. An explicit range in a URL takes precedence for that view. Read-only share pages use their own URL state.

The layer suite passed 105 tests, including regressions for navigation, site isolation, custom dates, explicit links and unavailable storage. Two opt-in tests were skipped. A Chromium check against the compiled Paleologu admin application verified the displayed filter and the period on the first metrics request after navigation.
