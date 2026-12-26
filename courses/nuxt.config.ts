import { fileURLToPath } from 'node:url';
export default defineNuxtConfig({
  modules: [fileURLToPath(new URL('../database/register-http.ts', import.meta.url))],
  alias: { '#courses': fileURLToPath(new URL('.', import.meta.url)) },
  runtimeConfig: { courses: { allowedOrigins: '', invitationSecret: '' }, public: { courses: { locale: 'ro-RO', timezone: 'Europe/Bucharest' } } },
  routeRules: { '/api/admin/courses/**': { headers: { 'cache-control': 'no-store' } }, '/api/courses/v1/**': { cors: false, headers: { 'cache-control': 'no-store' } } },
  appConfig: { adminWorkspace: { sections: [{ id: 'courses', title: 'Courses', group: 'Learning', fold: true, requiresRoles: ['admin'], items: [
    { label: 'Courses', route: '/admin/courses', icon: 'mdi:school-outline', requiresRoles: ['admin'] },
    { label: 'Add course', route: '/admin/courses/new', icon: 'mdi:plus', tab: 'action', requiresRoles: ['admin'] },
    { label: 'Instructors', route: '/admin/courses/instructors', icon: 'mdi:account-school-outline', requiresRoles: ['admin'] },
    { label: 'Offerings', route: '/admin/courses/offerings', icon: 'mdi:calendar-outline', requiresRoles: ['admin'] },
  ] }, { id: 'course-attendees', title: 'Attendees', group: 'Learning', requiresRoles: ['admin'], items: [
    { label: 'Attendees', route: '/admin/attendees', icon: 'mdi:account-group-outline', requiresRoles: ['admin'] },
  ] }] } },
});
