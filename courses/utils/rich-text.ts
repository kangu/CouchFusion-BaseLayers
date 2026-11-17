import sanitizeHtml from 'sanitize-html';
// Matches the content layer editor's document schema; no styles, classes, embeds or images.
const options: sanitizeHtml.IOptions = {
  allowedTags: ['p','br','strong','b','em','i','s','code','pre','blockquote','ul','ol','li','h1','h2','h3','h4','h5','h6','hr','span','a'],
  allowedAttributes: { a: ['href','title','target','rel','download'] },
  allowedSchemes: ['http','https','mailto','tel'],
  allowProtocolRelative: false,
  transformTags: { a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, ...(attribs.target === '_blank' ? { rel: 'noopener noreferrer' } : {}) } }) },
};
const hasMarkup = (value: string) => /<\/?[a-z][^>]*>/i.test(value);
/** Keep legacy plain text unchanged in storage; sanitize all submitted HTML on the server. */
export function sanitizeCoursesRichText(value: string): string {
  return hasMarkup(value) ? sanitizeHtml(value, options) : value;
}
/** Safe on both SSR and client, including old plain text and pre-existing stored HTML. */
export function coursesRichTextHtml(value = ''): string {
  if (hasMarkup(value)) return sanitizeHtml(value, options);
  const escaped = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return escaped ? `<p>${escaped.replace(/\r?\n/g, '<br>')}</p>` : '';
}
