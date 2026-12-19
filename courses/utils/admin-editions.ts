import { coursesFilterValues as multi } from './filter-values';
import { CoursesError } from './courses';
import { coursesFuzzyScore, coursesLocalDate, type CoursesAdminIndexRow } from './admin-catalog';
import type { DeliveryMode, OfferingStatus } from './types';

/** Where an edition sits relative to now. Unscheduled editions have no sessions yet. */
export type CoursesEditionTiming = 'ongoing' | 'upcoming' | 'past' | 'unscheduled';
export const coursesEditionTimings: CoursesEditionTiming[] = ['ongoing', 'upcoming', 'unscheduled', 'past'];
export const coursesEditionSorts = ['timeline', 'start-asc', 'start-desc', 'days-asc', 'days-desc', 'title-asc', 'occupancy-desc'] as const;
export interface CoursesAdminEditionRow {
  id: string; title: string; courseId: string; courseTitle: string | null; category: string;
  instructors: Array<{ id: string; name: string }>; status: OfferingStatus; mode: DeliveryMode; timezone: string;
  timing: CoursesEditionTiming; startsAt: string | null; endsAt: string | null; nextSessionAt: string | null;
  startDate: string | null; days: number; meetings: number; capacity: number | null; occupied: number; requested: number;
}
export interface CoursesAdminEditionsTable {
  items: CoursesAdminEditionRow[]; total: number; editionTotal: number; page: number; pages: number; limit: number;
  timingCounts: Record<CoursesEditionTiming, number>;
  facets: { instructors: Array<{ id: string; name: string }>; categories: string[]; courses: Array<{ id: string; title: string }> };
}

function text(q: Record<string, unknown>, key: string, max = 120) {
  const value = q[key] ?? '';
  if (typeof value !== 'string' || value.length > max) throw new CoursesError(400, `Invalid ${key}.`);
  return value.trim();
}
function integer(q: Record<string, unknown>, key: string, min: number, max: number, fallback: number) {
  const raw = q[key]; if (raw === undefined || raw === '') return fallback;
  const n = Number(raw); if (!Number.isInteger(n) || n < min || n > max) throw new CoursesError(400, `Invalid ${key}.`);
  return n;
}
function date(q: Record<string, unknown>, key: string) {
  const value = text(q, key, 10);
  if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) throw new CoursesError(400, `Invalid ${key}.`);
  return value;
}
const timingRank: Record<CoursesEditionTiming, number> = { ongoing: 0, upcoming: 1, unscheduled: 2, past: 3 };

/** Filters, sorts and pages every edition from the admin overview rows. */
export function buildCoursesAdminEditionsTable(records: CoursesAdminIndexRow[], query: Record<string, unknown>, now = new Date().toISOString()): CoursesAdminEditionsTable {
  const search = text(query, 'search');
  const timing = multi(query.timing, 'timing', coursesEditionTimings);
  const status = multi(query.status, 'status', ['draft', 'open', 'closed', 'cancelled']);
  const mode = multi(query.mode, 'mode', ['online', 'in-person']);
  const categories = multi(query.categories, 'categories');
  const instructor = multi(query.instructor, 'instructor');
  const course = multi(query.course, 'course');
  const sortValue = text(query, 'sort') || 'timeline';
  if (!(coursesEditionSorts as readonly string[]).includes(sortValue)) throw new CoursesError(400, 'Invalid sort.');
  const sort = sortValue as typeof coursesEditionSorts[number];
  const dateFrom = date(query, 'dateFrom'), dateTo = date(query, 'dateTo');
  if (dateFrom && dateTo && dateFrom > dateTo) throw new CoursesError(400, 'Invalid filter range.');
  const limit = integer(query, 'limit', 1, 50, 20), requestedPage = integer(query, 'page', 1, 100000, 1);
  const nowMs = Date.parse(now);

  const instructors = records.filter((r): r is Extract<CoursesAdminIndexRow, { kind: 'instructor' }> => r.kind === 'instructor')
    .map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'ro'));
  const instructorMap = new Map(instructors.map(i => [i.id, i]));
  const courses = new Map(records.filter((r): r is Extract<CoursesAdminIndexRow, { kind: 'course' }> => r.kind === 'course').map(c => [c.id, c]));
  const offerings = records.filter((r): r is Extract<CoursesAdminIndexRow, { kind: 'offering' }> => r.kind === 'offering');

  const rows = offerings.map((o): { row: CoursesAdminEditionRow; score: number | null } => {
    const c = courses.get(o.courseId);
    const sessions = [...o.sessions].filter(s => Number.isFinite(Date.parse(s.startsAt)) && Number.isFinite(Date.parse(s.endsAt)))
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    const startsAt = sessions[0]?.startsAt ?? null;
    const endsAt = sessions.length ? sessions.reduce((latest, s) => Date.parse(s.endsAt) > Date.parse(latest) ? s.endsAt : latest, sessions[0].endsAt) : null;
    const rowTiming: CoursesEditionTiming = !startsAt || !endsAt ? 'unscheduled'
      : Date.parse(endsAt) < nowMs ? 'past' : Date.parse(startsAt) > nowMs ? 'upcoming' : 'ongoing';
    const lectors = (c?.instructorIds ?? []).map(id => instructorMap.get(id) ?? { id, name: 'Lector indisponibil' });
    const counts = o.counts;
    const row: CoursesAdminEditionRow = {
      id: o.id, title: o.title, courseId: o.courseId, courseTitle: c?.title ?? null, category: c?.category ?? '',
      instructors: lectors, status: o.status as OfferingStatus, mode: o.mode, timezone: o.timezone || 'Europe/Bucharest',
      timing: rowTiming, startsAt, endsAt,
      nextSessionAt: sessions.find(s => Date.parse(s.endsAt) >= nowMs)?.startsAt ?? null,
      startDate: startsAt ? coursesLocalDate(startsAt, o.timezone || 'Europe/Bucharest') : null,
      days: new Set(sessions.map(s => coursesLocalDate(s.startsAt, o.timezone || 'Europe/Bucharest'))).size,
      meetings: sessions.length, capacity: typeof o.capacity === 'number' ? o.capacity : null,
      occupied: (counts?.active ?? 0) + (counts?.held ?? 0), requested: counts?.requested ?? 0,
    };
    return { row, score: coursesFuzzyScore(`${o.title} ${c?.title ?? ''} ${c?.category ?? ''} ${lectors.map(i => i.name).join(' ')}`, search) };
  });

  // Every filter except timing, so the timing chips can show what each choice would return.
  const candidates = rows.filter(({ row, score }) => score !== null
    && (!status.length || status.includes(row.status)) && (!mode.length || mode.includes(row.mode))
    && (!categories.length || categories.includes(row.category)) && (!course.length || course.includes(row.courseId))
    && (!instructor.length || instructor.some(id => id === 'unassigned' ? !row.instructors.length : row.instructors.some(i => i.id === id)))
    && (!dateFrom || (row.startDate !== null && row.startDate >= dateFrom)) && (!dateTo || (row.startDate !== null && row.startDate <= dateTo)));
  const timingCounts: Record<CoursesEditionTiming, number> = { ongoing: 0, upcoming: 0, unscheduled: 0, past: 0 };
  for (const { row } of candidates) timingCounts[row.timing]++;
  const matched = candidates.filter(({ row }) => !timing.length || timing.includes(row.timing));

  const start = (row: CoursesAdminEditionRow) => row.startsAt ? Date.parse(row.startsAt) : undefined;
  const byValue = (a: number | undefined, b: number | undefined, desc: boolean) =>
    a === undefined ? (b === undefined ? 0 : 1) : b === undefined ? -1 : (a - b) * (desc ? -1 : 1);
  matched.sort(({ row: a }, { row: b }) => {
    let delta = 0;
    if (sort === 'timeline') {
      // Ongoing and upcoming by nearest start, then unscheduled, then the most recently ended.
      delta = timingRank[a.timing] - timingRank[b.timing]
        || (a.timing === 'past' ? byValue(start(a), start(b), true) : byValue(start(a), start(b), false));
    } else if (sort === 'start-asc' || sort === 'start-desc') delta = byValue(start(a), start(b), sort === 'start-desc');
    else if (sort === 'days-asc' || sort === 'days-desc') delta = byValue(a.meetings ? a.days : undefined, b.meetings ? b.days : undefined, sort === 'days-desc');
    else if (sort === 'occupancy-desc') delta = (b.capacity ? b.occupied / b.capacity : -1) - (a.capacity ? a.occupied / a.capacity : -1);
    return delta || (a.courseTitle ?? '').localeCompare(b.courseTitle ?? '', 'ro') || a.title.localeCompare(b.title, 'ro') || a.id.localeCompare(b.id);
  });

  const total = matched.length, pages = Math.max(1, Math.ceil(total / limit)), page = Math.min(requestedPage, pages);
  const listedCourses = [...new Set(offerings.map(o => o.courseId))]
    .map(id => ({ id, title: courses.get(id)?.title ?? 'Curs indisponibil' })).sort((a, b) => a.title.localeCompare(b.title, 'ro'));
  return {
    items: matched.slice((page - 1) * limit, page * limit).map(x => x.row), total, editionTotal: offerings.length, page, pages, limit, timingCounts,
    facets: {
      instructors, courses: listedCourses,
      categories: [...new Set([...courses.values()].map(c => c.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ro')),
    },
  };
}
