# Courses layer
Nuxt 4 / Vue 3.5. Reusable course catalog, dated offerings, seats and enrollment.
See docs/implementation-plan.md and utils/types.ts. Course records never contain card data.
All admin HTTP paths stay under /api/admin/courses and pages under /admin/courses.
Public APIs under /api/courses/v1 explicitly project safe fields. Private reads require a
current CouchDB AuthSession and ownership; writes require same-origin and JSON. Every existing
admin edit carries _rev. Capacity and enrollments share one offering document and CAS retries.
Keep courses-specific exported server names. Explicit imports; no product dependency.
