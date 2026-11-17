import { CoursesError } from './courses';
/** OR within a field, AND between fields. Accept legacy scalar query parameters. */
export function coursesFilterValues(raw: unknown, key: string, allowed?: string[]): string[] {
  const values = raw === undefined || raw === '' ? [] : Array.isArray(raw) ? raw : [raw];
  if (values.length > 50 || values.some(v => typeof v !== 'string' || !v.trim() || v.length > 120 || allowed && !allowed.includes(v.trim()))) throw new CoursesError(400, `Invalid ${key}.`);
  return [...new Set((values as string[]).map(v => v.trim()))];
}
