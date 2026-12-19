import { buildCoursesAdminEditionsTable } from '../../utils/admin-editions';
export const COURSES_EDITIONS_STORAGE_KEY = 'courses-admin:editions:v1';
export const coursesEditionsDefaults = () => ({ search: '', timing: [] as string[], status: [] as string[], mode: [] as string[], categories: [] as string[], instructor: [] as string[], course: [] as string[], dateFrom: '', dateTo: '', sort: 'timeline', limit: 20 });
const lists = ['timing', 'status', 'mode', 'categories', 'instructor', 'course'] as const;
export function restoreCoursesEditionsState(raw: string | null) {
  const fallback = { filters: coursesEditionsDefaults(), page: 1 };
  try {
    const saved = JSON.parse(raw || 'null');
    if (saved?.version !== 1 || !saved.filters || typeof saved.filters !== 'object') return fallback;
    const filters = coursesEditionsDefaults();
    for (const key of Object.keys(filters) as Array<keyof typeof filters>) {
      if (Object.hasOwn(saved.filters, key)) (filters as any)[key] = saved.filters[key];
    }
    if (lists.some(key => !Array.isArray(filters[key])) || ![10, 20, 50].includes(filters.limit)) return fallback;
    if (['search', 'dateFrom', 'dateTo', 'sort'].some(key => typeof (filters as any)[key] !== 'string')) return fallback;
    const page = saved.page;
    if (!Number.isInteger(page) || page < 1 || page > 100000) return fallback;
    // Reuse the API's bounded query validation.
    buildCoursesAdminEditionsTable([], { ...filters, page });
    return { filters, page };
  } catch { return fallback; }
}
