import { describe, it, expect } from 'vitest';
import { coursesPageNumbers } from '../app/utils/courses-pagination';
describe('course page navigation', () => {
 it('shows every page for small result sets', () => expect(coursesPageNumbers(1,2)).toEqual([1,2]));
 it('keeps first, last and the current neighborhood with gaps', () => expect(coursesPageNumbers(10,20)).toEqual([1,null,9,10,11,null,20]));
 it('expands the window near both ends without duplicates', () => {
  expect(coursesPageNumbers(1,20)).toEqual([1,2,3,4,5,null,20]);
  expect(coursesPageNumbers(20,20)).toEqual([1,null,16,17,18,19,20]);
 });
});
