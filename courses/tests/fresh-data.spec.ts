import { describe, it, expect } from 'vitest';
import { freshCoursesData } from '../app/utils/courses-fetch';
describe('course fetch hydration', () => {
  const course = { course: { title: 'Călătorie de studiu în Roma', _rev: '1-test' } };
  it('preserves the SSR course and revision while the editor hydrates', () => {
    expect(freshCoursesData('course', { isHydrating: true, payload: { data: { course } } })).toBe(course);
  });
  it('requires fresh data on later navigation instead of stale payload revisions', () => {
    expect(freshCoursesData('course', { isHydrating: false, payload: { data: { course } } })).toBeUndefined();
  });
});
