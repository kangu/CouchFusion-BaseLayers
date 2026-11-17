/** First/last pages and a compact window around the current page; null marks a gap. */
export function coursesPageNumbers(page: number, pages: number): Array<number | null> {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const selected = new Set([1, pages]);
  const start = Math.max(2, Math.min(page - 1, pages - 4));
  const end = Math.min(pages - 1, Math.max(page + 1, 5));
  for (let i = start; i <= end; i++) selected.add(i);
  const result: Array<number | null> = [];
  let previous = 0;
  for (const value of [...selected].sort((a,b)=>a-b)) {
    if (value - previous === 2) result.push(previous + 1);
    else if (value - previous > 2) result.push(null);
    result.push(value); previous = value;
  }
  return result;
}
