import { describe, it, expect } from 'vitest';
import { buildCoursesAdminEditionsTable } from '../utils/admin-editions';
import { buildCoursesAdminTable } from '../utils/admin-catalog';
const now = '2026-11-14T12:00:00Z';
const course = (id: string, extra = {}) => ({ kind: 'course', id, title: `Curs ${id}`, slug: id, category: 'Filosofie', status: 'published', audience: 'adults', instructorIds: ['i1'], lessonCount: 0, updatedAt: now, ...extra });
const session = (start: string, end = start.replace('10:00', '12:00')) => ({ startsAt: start, endsAt: end });
const offering = (id: string, courseId: string, sessions: Array<{ startsAt: string; endsAt: string }>, extra = {}) =>
  ({ kind: 'offering', id, courseId, title: `Ediția ${id}`, status: 'open', mode: 'online', timezone: 'Europe/Bucharest', capacity: 10, sessions, counts: { active: 3, held: 1, requested: 2, cancelled: 0, revoked: 0 }, ...extra });
const rows: any[] = [
  course('a'), course('b', { category: 'Istorie', instructorIds: [] }), { kind: 'instructor', id: 'i1', name: 'Theodor Paleologu' },
  offering('later', 'a', [session('2027-03-01T10:00:00Z')]),
  offering('soon', 'a', [session('2026-11-20T10:00:00Z'), session('2026-11-21T10:00:00Z')]),
  offering('now', 'b', [session('2026-11-10T10:00:00Z'), session('2026-11-18T10:00:00Z')], { mode: 'in-person' }),
  offering('old', 'a', [session('2025-01-01T10:00:00Z')]),
  offering('older', 'b', [session('2024-01-01T10:00:00Z')], { status: 'cancelled' }),
  offering('blank', 'b', [], { status: 'draft' }),
];
const ids = (query: Record<string, unknown>) => buildCoursesAdminEditionsTable(rows, query, now).items.map(r => r.id);

describe('admin editions table', () => {
  it('orders the timeline as ongoing, upcoming by nearest start, unscheduled, then most recent past', () => {
    expect(ids({})).toEqual(['now', 'soon', 'later', 'blank', 'old', 'older']);
  });
  it('derives timing, days, seats and the next session', () => {
    const table = buildCoursesAdminEditionsTable(rows, {}, now);
    expect(table.timingCounts).toEqual({ ongoing: 1, upcoming: 2, unscheduled: 1, past: 2 });
    expect(table.items[0]).toMatchObject({ id: 'now', timing: 'ongoing', nextSessionAt: '2026-11-18T10:00:00Z', days: 2, meetings: 2, occupied: 4, requested: 2, capacity: 10, courseTitle: 'Curs b', instructors: [] });
    expect(table.items.find(r => r.id === 'blank')).toMatchObject({ timing: 'unscheduled', startsAt: null, days: 0 });
    expect(table.facets.courses.map(c => c.id)).toEqual(['a', 'b']);
  });
  it('combines timing with other filters and counts timing choices under the other filters', () => {
    expect(ids({ timing: ['upcoming', 'ongoing'] })).toEqual(['now', 'soon', 'later']);
    const table = buildCoursesAdminEditionsTable(rows, { course: 'a', timing: 'past' }, now);
    expect(table.items.map(r => r.id)).toEqual(['old']);
    expect(table.timingCounts).toEqual({ ongoing: 0, upcoming: 2, unscheduled: 0, past: 1 });
    expect(ids({ mode: 'in-person' })).toEqual(['now']);
    expect(ids({ instructor: 'unassigned', status: ['open', 'draft'] })).toEqual(['now', 'blank']);
    expect(ids({ categories: 'Istorie', dateFrom: '2025-01-01' })).toEqual(['now']);
    expect(ids({ search: 'paleologu', timing: 'upcoming' })).toEqual(['soon', 'later']);
  });
  it('sorts by start, days and occupancy and pages the result', () => {
    expect(ids({ sort: 'start-desc' })).toEqual(['later', 'soon', 'now', 'old', 'older', 'blank']);
    expect(ids({ sort: 'days-desc' }).slice(0, 2)).toEqual(['soon', 'now']); // equal days: course title breaks the tie
    const page = buildCoursesAdminEditionsTable(rows, { limit: 2, page: 2 }, now);
    expect(page).toMatchObject({ total: 6, pages: 3, page: 2, editionTotal: 6 });
    expect(page.items.map(r => r.id)).toEqual(['later', 'blank']);
  });
  it('rejects invalid queries', () => {
    for (const q of [{ timing: 'soon' }, { sort: 'days' }, { dateFrom: '2027-02-30' }, { dateFrom: '2027-02-02', dateTo: '2027-01-01' }, { limit: 500 }])
      expect(() => buildCoursesAdminEditionsTable(rows, q, now)).toThrow();
  });
  it('gives the courses table edition and upcoming counts', () => {
    const table = buildCoursesAdminTable(rows, {}, now);
    expect(table.items.find(r => r.id === 'a')).toMatchObject({ editionCount: 3, upcomingCount: 2 });
    // b: ongoing edition, cancelled past edition and an unscheduled draft all count; only the ongoing one is upcoming.
    expect(table.items.find(r => r.id === 'b')).toMatchObject({ editionCount: 3, upcomingCount: 1 });
  });
});
