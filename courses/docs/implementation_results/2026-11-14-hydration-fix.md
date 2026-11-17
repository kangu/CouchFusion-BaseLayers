# Course editor hydration fix

Reproduced in the authenticated browser: SSR initially displays the Rome course, then the
client editor has an empty title and draft defaults, although its API returns the saved record.
`getCachedData: () => undefined` discards SSR payload data during hydration. Nuxt defers the
client fetch until mount, so the one-time editor initialization runs without data.

Added shared freshCoursesData: use payload data only while isHydrating; fetch fresh on later
navigation. Applied to all course fetch consumers so offerings and public pages do not repeat
the same hydration gap. No auth changes or stale revision caching introduced.

Verification: 27 tests pass, optional real DB integration skipped. Two new tests cover SSR
payload preservation and cache refusal after hydration. Authenticated browser check on
/admin/courses/calatorie-de-studiu-in-roma-fascista-si-imperiala confirms title, description and
published status after hydration. Submitting the existing values unchanged succeeds with
'Cursul a fost salvat.' and no errors. Course content unchanged; save advances CouchDB revision.
