<script setup lang="ts">
import { computed } from 'vue';
import { definePageMeta } from '#imports';
import { useCoursesList } from '../../../utils/courses-list-state';
import CoursesListPager from '../../../components/courses/CoursesListPager.vue';
import type { CoursesAdminTable } from '../../../../utils/admin-catalog';
import { COURSES_CATALOG_STORAGE_KEY, coursesCatalogDefaults as defaults, restoreCoursesCatalogState } from '../../../utils/courses-catalog-state';
import CoursesMultiSelectFilter from '../../../components/courses/CoursesMultiSelectFilter.vue';
import CoursesSurface from '../../../components/courses/CoursesSurface.vue';
definePageMeta({ layout: 'admin-workspace', middleware: ['auth', 'role-auth'], authAllowedRoles: ['admin'] });
const {filters,page,searchInput,data,pending,error,refresh,go:goToPage,reset}=await useCoursesList<ReturnType<typeof defaults>,CoursesAdminTable>({endpoint:'/api/admin/courses/catalog/table',key:'courses-admin-catalog-table',storageKey:COURSES_CATALOG_STORAGE_KEY,defaults,restore:restoreCoursesCatalogState});
const resultRange = computed(() => {
  const d = data.value;
  return d?.total ? `${(d.page - 1) * d.limit + 1}–${Math.min(d.page * d.limit, d.total)} din ${d.total}` : '0 rezultate';
});
const activeCount = computed(() => Object.entries(filters).filter(([key, value]) => !['sort','limit'].includes(key) && (Array.isArray(value) ? value.length > 0 : value !== '')).length);
const statusNames = { draft: 'Ciornă', published: 'Publicat', archived: 'Arhivat' };
const editionsLink = (courseId: string) => `/admin/courses/offerings?course=${encodeURIComponent(courseId)}`;
const errorText = computed(() => {
  const e = error.value as any;
  return e?.data?.data?.message || e?.data?.statusMessage || 'Catalogul nu a putut fi încărcat.';
});
</script>
<template>
  <CoursesSurface admin class="courses-catalog-list">
    <form role="search" class="catalog-filters" aria-label="Filtrează cursurile" @submit.prevent="filters.search = searchInput.trim()">
      <div class="catalog-filter-top">
        <label class="catalog-search">Caută în catalog
          <input v-model="searchInput" type="search" name="search" maxlength="120" placeholder="Titlu, lector sau categorie…" aria-describedby="catalog-search-help" />
        </label>
        <label>Ordonează
          <select v-model="filters.sort" name="sort">
            <option value="relevance">Relevanță / A–Z</option><option value="title-asc">Titlu · A–Z</option><option value="title-desc">Titlu · Z–A</option>
            <option value="updated-desc">Modificate recent</option>
          </select>
        </label>
        <button class="catalog-reset" type="button" :disabled="!activeCount && !searchInput && filters.sort === 'relevance'" @click="reset">Resetează filtrele<span v-if="activeCount"> ({{ activeCount }})</span></button>
      </div>
      <p id="catalog-search-help" class="catalog-visually-hidden">Căutare aproximativă după cuvinte, cu toleranță la greșeli de tastare și fără diacritice.</p>
      <div class="catalog-filter-grid">
        <CoursesMultiSelectFilter v-model="filters.instructor" name="instructor" label="Lectori" placeholder="Toți lectorii" :options="[{value:'unassigned',label:'Fără lector asociat'},...(data?.facets.instructors ?? []).map(i=>({value:i.id,label:i.name}))]" />
        <CoursesMultiSelectFilter v-model="filters.categories" name="categories" label="Categorii" placeholder="Toate categoriile" :options="data?.facets.categories ?? []" />
        <CoursesMultiSelectFilter v-model="filters.status" name="status" label="Publicare" placeholder="Toate stările" :options="[{value:'published',label:'Publicat'},{value:'draft',label:'Ciornă'},{value:'archived',label:'Arhivat'}]" />
        <CoursesMultiSelectFilter v-model="filters.audience" name="audience" label="Public" placeholder="Toate vârstele" :options="[{value:'adults',label:'Adulți'},{value:'children',label:'Copii'}]" />
        <CoursesMultiSelectFilter v-model="filters.mode" name="mode" label="Format" placeholder="Toate formatele" :options="[{value:'online',label:'Online'},{value:'in-person',label:'În sală'}]" />
        <CoursesMultiSelectFilter v-model="filters.schedule" name="schedule" label="Programare" placeholder="Toate edițiile" :options="[{value:'upcoming',label:'Viitoare / în desfășurare'},{value:'past',label:'Încheiate'},{value:'unscheduled',label:'Fără ediție programată'}]" />
      </div>
    </form>
    <div class="catalog-result-bar">
      <p role="status" aria-live="polite">{{ pending ? 'Se caută în catalog…' : `${resultRange} · ${data?.catalogTotal ?? 0} cursuri în catalog${error ? ' · ultimele rezultate încărcate' : ''}` }}</p>
      <CoursesListPager v-model:limit="filters.limit" :page="data?.page??1" :pages="data?.pages??1" :pending="pending" @go="goToPage" />
    </div>
    <div v-if="error" role="alert">{{ errorText }} <button type="button" @click="refresh()">Reîncearcă</button></div>
    <div v-if="data?.items.length" class="table-scroll catalog-table" role="region" aria-label="Cursuri filtrate" tabindex="0" :aria-busy="pending">
      <table>
        <caption class="catalog-visually-hidden">Datele edițiilor sunt în tabelul Ediții de curs; coloana Ediții duce la edițiile cursului.</caption>
        <thead><tr><th scope="col">Curs</th><th scope="col">Categorie</th><th scope="col">Lectori</th><th scope="col">Participanți</th><th scope="col">Ediții</th><th scope="col">Format</th><th scope="col">Stare</th></tr></thead>
        <tbody><tr v-for="course in data.items" :key="course.id">
          <th scope="row"><a :href="`/admin/courses/${encodeURIComponent(course.id)}`">{{ course.title }}</a></th>
          <td>{{ course.category || 'Fără categorie' }}</td>
          <td><ul v-if="course.instructors.length" class="catalog-lectors"><li v-for="lector in course.instructors" :key="lector.id">{{ lector.name }}</li></ul><span v-else class="muted">Neasociat</span></td>
          <td><a :href="`/admin/courses/attendees/${encodeURIComponent(course.id)}`">{{ course.attendees?.active ?? 0 }} confirmați</a><span class="catalog-secondary">{{course.attendees?.held ?? 0}} rezervați · {{course.attendees?.requested ?? 0}} în așteptare</span></td>
          <td class="catalog-editions"><template v-if="course.editionCount"><a :href="editionsLink(course.id)">{{ course.editionCount === 1 ? '1 ediție' : `${course.editionCount} ediții` }}</a><span v-if="course.upcomingCount" class="catalog-upcoming">{{ course.upcomingCount === 1 ? '1 viitoare' : `${course.upcomingCount} viitoare` }}</span></template><span v-else class="muted">Fără ediții</span></td>
          <td>{{ course.schedule ? (course.schedule.mode === 'online' ? 'Online' : 'În sală') : '—' }}</td>
          <td><span class="course-status" :data-status="course.status">{{ statusNames[course.status] }}</span></td>
        </tr></tbody>
      </table>
    </div>
    <div v-else-if="!pending && !error" class="catalog-empty"><h2>{{ data?.catalogTotal ? 'Niciun curs nu corespunde filtrelor.' : 'Catalogul este gol.' }}</h2><p>Schimbă criteriile sau resetează filtrele pentru a vedea toate cursurile.</p><button v-if="activeCount" type="button" @click="reset">Arată toate cursurile</button></div>

    <p class="catalog-footnote">Datele, zilele și capacitatea fiecărei ediții sunt în <a href="/admin/courses/offerings">Ediții de curs</a>. Edițiile ciornă și anulate nu sunt numărate.</p>
  </CoursesSurface>
</template>
<style scoped>
.catalog-filters { background: var(--aw-surface, white); border: 1px solid var(--aw-line, #dfe5de); border-radius: 12px; padding: 20px; }
.catalog-filter-top { display: flex; flex-wrap: wrap; align-items: end; gap: 16px; }
.catalog-filter-top > label { flex: 1 1 210px; margin: 0; min-inline-size: 0; }
.catalog-filter-top .catalog-search { flex: 3 1 320px; }
.catalog-reset { margin-block-end: 0; }
.catalog-hint { color: var(--aw-muted, #657068); font-size: .8125rem; margin-block: 8px 20px; }
.catalog-filter-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: 16px; border-top: 1px solid var(--aw-line, #dfe5de); padding-block-start: 16px; }
.catalog-filter-grid > label { margin-block-end: 0; min-inline-size: 0; }
.catalog-result-bar, .catalog-pagination { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; margin-block: 20px; font-size: .875rem; }
.catalog-result-bar label { display: flex; align-items: center; gap: 12px; margin: 0; }
.catalog-result-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.catalog-result-bar select { inline-size: auto; }
.catalog-table { max-block-size: 70dvh; }
.catalog-table table { border-collapse: separate; border-spacing: 0; min-inline-size: 860px; }
.catalog-table thead { position: sticky; inset-block-start: 0; z-index: 2; }
.catalog-table tbody th { position: sticky; inset-inline-start: 0; z-index: 1; background: var(--aw-surface, white); min-inline-size: 230px; max-inline-size: 360px; white-space: normal; font-weight: 500; }
.catalog-table tbody th a { color: var(--aw-ink, #202922); text-decoration: none; display: block; max-inline-size: 360px; white-space: normal; overflow-wrap: anywhere; line-height: 1.5; padding-block: 8px; }
.catalog-table tbody th a:hover { text-decoration: underline; }
.catalog-table td { vertical-align: top; }
.catalog-table time { white-space: nowrap; font-variant-numeric: tabular-nums; }
.catalog-secondary { display: block; color: var(--aw-muted, #657068); font-size: .8125rem; font-weight: 400; margin-block-start: 4px; }
.catalog-lectors { list-style: none; padding: 0; margin: 0; min-inline-size: 150px; }
.catalog-lectors li + li { margin-block-start: 6px; }
.catalog-editions { white-space: nowrap; }
.catalog-upcoming { display: block; inline-size: fit-content; margin-block-start: 4px; padding: 1px 8px; border-radius: 999px; background: var(--aw-accent-soft, #e3efe7); color: var(--aw-accent-text, #1f4d3a); font-size: .75rem; font-weight: 600; white-space: nowrap; }
.catalog-footnote { color: var(--aw-muted, #657068); font-size: .8125rem; margin-block: 16px; }
.catalog-empty { padding: 32px; text-align: center; border: 1px dashed var(--aw-line-strong, #c7d1c7); border-radius: 12px; }
@container course-admin (max-width: 600px) { .catalog-table tbody th { position: static; } .catalog-filters { padding: 16px; } }
</style>

<style scoped>
.catalog-visually-hidden { position: absolute; inline-size: 1px; block-size: 1px; padding: 0; margin: -1px; clip-path: inset(50%); overflow: hidden; white-space: nowrap; }
</style>

<style scoped>
.catalog-page-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.catalog-page-gap { padding-inline: 6px; }
.catalog-page-summary { font-variant-numeric: tabular-nums; color: var(--aw-muted, #657068); }
.catalog-pagination .catalog-page-controls button { min-inline-size: 36px; padding-inline: 10px; }
.catalog-pagination .catalog-page-controls button[aria-current=page] { opacity: 1; cursor: default; background: var(--aw-accent, #255b45); color: white; border-color: var(--aw-accent, #255b45); font-weight: 600; }
</style>
