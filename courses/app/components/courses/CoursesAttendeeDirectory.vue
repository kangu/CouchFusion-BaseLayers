<script setup lang="ts">
import { ref, watch } from 'vue';
import { useCoursesList } from '../../utils/courses-list-state';
import CoursesEnrollmentDialog from './CoursesEnrollmentDialog.vue';
import CoursesListPager from './CoursesListPager.vue';
import CoursesMultiSelectFilter from './CoursesMultiSelectFilter.vue';
import CoursesSurface from './CoursesSurface.vue';
import { coursesEnrollmentLabels as labels } from '../../../utils/admin-attendees';
import { buildCoursesAttendeeDirectory, type CoursesDirectoryTable } from '../../../utils/attendee-directory';
const props=defineProps<{courseId?:string;offeringId?:string}>();
const editing=ref<{courseId?:string;offeringId?:string;enrollmentId?:string;bookingId?:string}|null>(null);
const defaults=()=>({search:'',courseId:(props.courseId?[props.courseId]:[]) as string[],offeringId:(props.offeringId?[props.offeringId]:[]) as string[],status:[] as string[],participation:[] as string[],sort:'name-asc',limit:20});
function restore(raw:string|null){
 const fallback={filters:defaults(),page:1};
 try{const saved=JSON.parse(raw||'null');if(saved?.version!==1||!Number.isInteger(saved.page)||saved.page<1)return fallback;const filters=defaults();for(const key of Object.keys(filters))if(Object.hasOwn(saved.filters||{},key))(filters as any)[key]=saved.filters[key];if(props.courseId)filters.courseId=[props.courseId];buildCoursesAttendeeDirectory([],[],{...filters,page:saved.page});if(![10,20,50].includes(filters.limit))return fallback;return {filters,page:saved.page};}catch{return fallback;}
}
const {filters,page,searchInput,data,pending,error,refresh,go,reset}=await useCoursesList<ReturnType<typeof defaults>,CoursesDirectoryTable>({endpoint:'/api/admin/courses/attendees',key:`attendees-${props.courseId||'all'}`,storageKey:`courses-admin:attendees:${props.courseId||'all'}:v2`,defaults,restore});
watch(()=>filters.courseId,()=>{filters.offeringId=[];},{flush:'sync'});
function open(row?:CoursesDirectoryTable['items'][number]){editing.value=row?{courseId:row.courseId,offeringId:row.offeringId,enrollmentId:row.id}:{courseId:props.courseId,offeringId:props.offeringId};}
const kinds:Record<string,string>={self:'Pentru sine',gift:'Cadou',guest:'Invitat'};
const date=(value:string)=>!Number.isFinite(Date.parse(value))?'—':new Intl.DateTimeFormat('ro-RO',{dateStyle:'medium',timeZone:'Europe/Bucharest'}).format(new Date(value));
</script>
<template>
<CoursesSurface admin class="attendee-directory"><div class="directory-controls"><a v-if="courseId" :href="`/admin/courses/${courseId}`">← Editează cursul</a><button type="button" @click="open()">Adaugă participant</button></div>
 <form role="search" class="directory-filters" aria-label="Filtrează participanții" @submit.prevent="filters.search=searchInput.trim()">
  <div class="directory-filter-top">
  <label class="directory-search">Caută participanți<input v-model="searchInput" name="search" type="search" maxlength="120" placeholder="Nume, email, cont sau curs…" /></label>
  <label>Ordonează<select v-model="filters.sort" name="sort"><option value="name-asc">Nume · A–Z</option><option value="name-desc">Nume · Z–A</option><option value="created-desc">Înscrieri recente</option><option value="created-asc">Înscrieri vechi</option><option value="updated-desc">Modificate recent</option><option value="course-asc">Curs · A–Z</option></select></label>
  <button type="button" @click="reset">Resetează</button>
  </div>
  <div class="directory-filter-grid">
  <CoursesMultiSelectFilter v-if="!courseId" v-model="filters.courseId" name="courseId" label="Cursuri" placeholder="Toate cursurile" :options="(data?.courses ?? []).map(c=>({value:c.id,label:c.title}))" />
  <CoursesMultiSelectFilter v-model="filters.offeringId" name="offeringId" label="Ediții" placeholder="Toate edițiile" :options="(data?.offerings ?? []).map(e=>({value:e.id,label:e.title}))" />
  <CoursesMultiSelectFilter v-model="filters.status" name="status" label="Stare" placeholder="Toate stările" :options="Object.entries(labels).map(([value,label])=>({value,label}))" />
  <CoursesMultiSelectFilter v-model="filters.participation" name="participation" label="Participare" placeholder="Toate tipurile" :options="Object.entries(kinds).map(([value,label])=>({value,label}))" />
  </div>
 </form>
 <div class="directory-controls"><p role="status" aria-live="polite">{{pending?'Se încarcă…':`${data?.total??0} rezultate din ${data?.totalRecords??0} înscrieri`}}</p><CoursesListPager v-model:limit="filters.limit" :page="data?.page??1" :pages="data?.pages??1" :pending="pending" @go="go" /></div>
 <div v-if="error" role="alert">{{(error as any)?.data?.statusMessage||'Lista nu a putut fi încărcată.'}} <button type="button" @click="refresh()">Reîncearcă</button></div>
 <div v-if="data?.items.length" class="table-scroll" role="region" aria-label="Participanți la toate cursurile" tabindex="0" :aria-busy="pending"><table><caption class="directory-caption">O înregistrare pentru fiecare participare la o ediție de curs.</caption><thead><tr><th scope="col">Participant</th><th scope="col">Cont organizator</th><th scope="col">Curs / ediție</th><th scope="col">Stare</th><th scope="col">Plată</th><th scope="col">Participare</th><th scope="col">Înscris la</th><th scope="col">Acțiuni</th></tr></thead><tbody><tr v-for="r in data.items" :key="`${r.offeringId}:${r.id}`"><th scope="row">{{r.attendeeName}}<small>{{r.attendeeEmail||'Fără email participant'}}</small></th><td>{{r.organizerName||r.userId||"Fără cont"}}<small>{{r.organizerEmail}}</small></td><td>{{r.courseTitle}}<small>{{r.offeringTitle}} · {{r.offeringStatus==='draft'?'Ciornă':r.offeringStatus==='cancelled'?'Anulată':r.offeringStatus==='open'?'Deschisă':'Închisă'}}</small></td><td>{{labels[r.status as keyof typeof labels]}}</td><td>{{({unpaid:"Neplătit",pending:"În curs",paid:"Plătit",review:"De verificat"} as Record<string,string>)[r.paymentState||"unpaid"]}}</td><td>{{kinds[r.participation]}}</td><td><time :datetime="r.createdAt">{{date(r.createdAt)}}</time></td><td><button type="button" @click="open(r)">Gestionează</button><button v-if="r.bookingId&&(!r.paymentState||r.paymentState==='unpaid')" type="button" @click="editing={courseId:r.courseId,offeringId:r.offeringId,bookingId:r.bookingId}">Adaugă invitat</button></td></tr></tbody></table></div>
 <p v-else-if="!pending&&!error">Niciun participant nu corespunde filtrelor.</p>
 <CoursesEnrollmentDialog v-if="editing" :key="editing.enrollmentId||'new'" v-bind="editing" :courses="data?.courses??[]" @close="editing=null" @saved="refresh()" />
</CoursesSurface>
</template>
<style scoped>
.directory-filters { padding:12px 16px; border:1px solid var(--aw-line,#dfe5de); border-radius:12px; background:var(--aw-surface,white); align-items:end; }
.directory-filters label { min-inline-size:0; margin:0; }
.directory-filter-top { display:flex; flex-wrap:wrap; align-items:end; gap:12px; }
.directory-filter-top > label { flex:1 1 180px; }
.directory-filter-top .directory-search { flex:3 1 280px; }
.directory-filter-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; margin-block-start:12px; padding-block-start:12px; border-top:1px solid var(--aw-line,#dfe5de); }
.directory-controls,.directory-navigation { display:flex; align-items:center; flex-wrap:wrap; gap:10px; }
.directory-controls { justify-content:space-between; margin-block:12px; }
.directory-navigation label { display:flex; align-items:center; gap:8px; margin:0; }
.directory-navigation select { inline-size:auto; }
.directory-pagination { display:flex; gap:6px; margin-block:16px; }
.directory-pagination [aria-current=page] { background:var(--aw-accent,#255b45);color:white;opacity:1; }
.attendee-directory table { min-inline-size:1000px; }
.attendee-directory tbody th { text-align:start;white-space:normal;min-inline-size:180px; }
.attendee-directory small { display:block;color:var(--aw-muted,#657068);font-weight:400;font-size:.8125rem; }
.directory-caption { text-align:start;color:var(--aw-muted,#657068);font-size:.8125rem;padding:12px; }
@container course-admin (max-width:700px) { .directory-filter-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
@container course-admin (max-width:420px) { .directory-filter-grid { grid-template-columns:1fr; } }
</style>
