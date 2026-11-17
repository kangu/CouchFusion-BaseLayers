import { describe, expect, it } from 'vitest';
import { restoreCoursesCatalogState, coursesCatalogDefaults } from '../app/utils/courses-catalog-state';
describe('catalog local preferences', () => {
  it('rejects corrupt, unsupported and invalid persisted state', () => {
    for (const raw of ['{', 'null', JSON.stringify({version:2}), ...[{search:null},{minDays:null},{limit:500},{status:'bad'},{dateFrom:'2026-02-30'},{categories:'oops'},{categories:[null]},{minDays:7,maxDays:2}].map(filters=>JSON.stringify({version:1,filters,page:2}))]) {
      expect(restoreCoursesCatalogState(raw)).toEqual({filters:coursesCatalogDefaults(),page:1});
    }
  });
  it('migrates scalar preferences and preserves multiple values',()=>{
    const state=restoreCoursesCatalogState(JSON.stringify({version:1,filters:{instructor:'i1',status:['draft','published'],mode:'online'},page:2}));
    expect(state.filters.instructor).toEqual(['i1']);expect(state.filters.status).toEqual(['draft','published']);expect(state.filters.mode).toEqual(['online']);expect(state.page).toBe(2);
  });
  it('restores allowed criteria only, retaining page and multiple categories', () => {
    const restored=restoreCoursesCatalogState(JSON.stringify({version:1,filters:{categories:['Istorie','Artă'],limit:10,admin:true},page:3}));
    expect(restored.page).toBe(3);
    expect(restored.filters.categories).toEqual(['Istorie','Artă']);
    expect(restored.filters).not.toHaveProperty('admin');
  });
});
