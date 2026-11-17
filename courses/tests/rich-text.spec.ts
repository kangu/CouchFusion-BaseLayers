import { describe, it, expect } from 'vitest';
import { coursesRichTextHtml, sanitizeCoursesRichText } from '../utils/rich-text';
import { normalizeCourse, normalizeInstructor } from '../utils/courses';
describe('course rich text boundaries', () => {
 it('preserves legacy text and line breaks without interpreting angle brackets', () => {
  const plain = 'First & second\n2 < 3';
  expect(sanitizeCoursesRichText(plain)).toBe(plain);
  expect(coursesRichTextHtml(plain)).toBe('<p>First &amp; second<br>2 &lt; 3</p>');
 });
 it('keeps editor formatting while removing executable HTML and unsafe links on save', () => {
  const dirty='<h2>Title</h2><p onclick="alert(1)"><strong>Bold</strong><script>alert(1)</script><a href="javascript:alert(1)">bad</a><img src=x onerror=alert(1)></p>';
  const course=normalizeCourse({title:'Test',description:dirty,summary:dirty,lessons:[{title:'Lesson',content:dirty}]});
  const instructor=normalizeInstructor({name:'Teacher',biography:dirty});
  for (const value of [course.description,course.summary,course.lessons[0].content,instructor.biography,coursesRichTextHtml(dirty)]) {
   expect(value).toContain('<strong>Bold</strong>');
   expect(value).not.toMatch(/script|onclick|onerror|<img|javascript:/);
  }
 });
 it('protects external tabs and strips styles and embedded objects', () => {
  expect(coursesRichTextHtml('<p style="position:fixed">Text</p><iframe src="https://evil.test"></iframe><a href="https://example.com" target="_blank">Link</a>')).toBe('<p>Text</p><a href="https://example.com" target="_blank" rel="noopener noreferrer">Link</a>');
 });
});
