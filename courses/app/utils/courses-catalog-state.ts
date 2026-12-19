import { buildCoursesAdminTable } from '../../utils/admin-catalog';
export const COURSES_CATALOG_STORAGE_KEY = 'courses-admin:catalog:v1';
export const coursesCatalogDefaults = () => ({ search: '', instructor: [] as string[], categories: [] as string[], status: [] as string[], audience: [] as string[], mode: [] as string[], schedule: [] as string[], dateFrom: '', dateTo: '', minDays: '' as string | number, maxDays: '' as string | number, sort: 'relevance', limit: 20 });
export function restoreCoursesCatalogState(raw: string | null) {
  const fallback = { filters: coursesCatalogDefaults(), page: 1 };
  try {
    const saved = JSON.parse(raw || 'null');
    if (saved?.version !== 1 || !saved.filters || typeof saved.filters !== 'object') return fallback;
    const filters = coursesCatalogDefaults();
    for (const key of Object.keys(filters) as Array<keyof typeof filters>) {
      if (Object.hasOwn(saved.filters, key)) (filters as any)[key] = saved.filters[key];
    }
    for (const key of ['instructor','status','audience','mode','schedule'] as const) { const value = filters[key] as unknown; if (typeof value === 'string') filters[key] = value ? [value] : []; }
    if (Object.entries(filters).some(([key, value]) => !['categories', 'instructor', 'status', 'audience', 'mode', 'schedule', 'limit', 'minDays', 'maxDays'].includes(key) && typeof value !== 'string')) return fallback;
    if (['minDays', 'maxDays'].some(key => !['string', 'number'].includes(typeof (filters as any)[key]))) return fallback;
    if (!Array.isArray(filters.categories) || ![10, 20, 50].includes(filters.limit)) return fallback;
    const page = saved.page;
    if (!Number.isInteger(page) || page < 1 || page > 100000) return fallback;
    // Reuse the API's bounded query validation, including date and day ranges.
    buildCoursesAdminTable([], { ...filters, page });
    // Session dates and days moved to the editions table: drop saved sorts and filters for them.
    if (/^(start|days)-/.test(filters.sort)) filters.sort = 'relevance';
    Object.assign(filters, { dateFrom: '', dateTo: '', minDays: '', maxDays: '' });
    return { filters, page };
  } catch { return fallback; }
}
