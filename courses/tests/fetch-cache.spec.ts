import { describe, it, expect } from 'vitest';
import { freshCoursesData } from '../app/utils/courses-fetch';
describe('course hydration cache', () => {
  it('uses the SSR payload initially but fetches restored filters even before hydration finishes', () => {
    const app = { isHydrating: true, payload: { data: { list: { total: 19 } } } };
    expect(freshCoursesData('list', app, { cause: 'initial' })).toEqual({ total: 19 });
    for (const cause of ['refresh:manual', 'watch', 'refresh:hook']) expect(freshCoursesData('list', app, { cause })).toBeUndefined();
    expect(freshCoursesData('list', { ...app, isHydrating: false }, { cause: 'initial' })).toBeUndefined();
  });
});
