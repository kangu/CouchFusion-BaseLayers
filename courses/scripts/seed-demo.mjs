// Explicit, localhost-only fixture importer. Never invoked on startup.
const base = process.env.COURSES_DEMO_BASE_URL || 'http://127.0.0.1:4130';
const origin = new URL(base).origin;
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname)) throw new Error('Demo seed is restricted to localhost.');
const session = process.env.COURSES_DEMO_AUTH_SESSION;
const write = process.argv.includes('--write');
const start = new Date(Date.now() + 30 * 86400000); start.setUTCHours(8, 0, 0, 0);
const ends = new Date(start.getTime() + 2 * 3600000);
const course = { title: 'Retorică — demonstrație', slug: 'demo-retorica', status: 'published', summary: 'Curs demonstrativ pentru integrarea frontendului.', description: 'Date de test, fără înscrieri sau plăți reale.', category: 'Retorică', audience: 'adults', sourceUrl: 'https://paleologu.com/', lessons: [{ id: 'introducere', title: 'Introducere', content: 'Acest material de test apare numai după confirmarea înscrierii.', published: true }] };
if (!write) {
 console.log(JSON.stringify({ course, offering: { title: 'Ediție demonstrativă', capacity: 2, registrationMode: 'free', startsAt: start.toISOString() } }, null, 2));
 console.log('Dry run. Use --write and COURSES_DEMO_AUTH_SESSION from a local admin login.');
 process.exit(0);
}
if (!session) throw new Error('COURSES_DEMO_AUTH_SESSION is required (local admin only).');
async function request(path, method, body) {
 const response = await fetch(origin + '/api/admin/courses/' + path, { method, headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: `AuthSession=${session}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
 if (!response.ok) throw new Error(`Demo import stopped: HTTP ${response.status}. Existing records were not overwritten.`);
 return response.json();
}
// A duplicate slug returns 409; this script deliberately does not overwrite edited fixtures.
const saved = await request('catalog', 'POST', course);
const result = await request('offerings', 'POST', { courseId: saved.course.id, title: 'Ediție demonstrativă', status: 'open', mode: 'online', timezone: 'Europe/Bucharest', capacity: 2, registrationMode: 'free', sessions: [{ title: 'Întâlnire demonstrativă', startsAt: start.toISOString(), endsAt: ends.toISOString(), meetingUrl: '', location: '' }] });
console.log(`Created demo course ${saved.course.id} and offering ${result.offering.id}.`);
