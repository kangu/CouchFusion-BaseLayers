// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, compileScript, compileTemplate } from "@vue/compiler-sfc";
import { defineComponent, h, ref, Suspense } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import CoursesMultiSelectFilter from '../app/components/courses/CoursesMultiSelectFilter.vue';
import CoursesClaimInvitation from '../app/components/courses/CoursesClaimInvitation.vue';
import CoursesCatalog from "../app/components/courses/CoursesCatalog.vue";
import CourseDetail from "../app/components/courses/CourseDetail.vue";
import CoursesMyLearning from "../app/components/courses/CoursesMyLearning.vue";
import CoursesCourseEditor from "../app/components/courses/CoursesCourseEditor.vue";
import CoursesInstructors from "../app/pages/admin/courses/instructors.vue";
import AttendeeDirectory from "../app/pages/admin/attendees.vue";
import CoursesPaymentLink from '../app/components/courses/CoursesPaymentLink.vue';
import CoursesEnrollmentEditor from '../app/components/courses/CoursesEnrollmentEditor.vue';
import CoursesAttendees from "../app/components/courses/CoursesAttendees.vue";
import CoursesAdminList from "../app/pages/admin/courses/index.vue";
import CoursesOfferingEditor from "../app/components/courses/CoursesOfferingEditor.vue";
import { coursesSafeLink } from "../app/utils/courses-ui";
vi.mock('../../content/app/components/admin/ContentRichTextField.vue', () => ({
  default: defineComponent({ props: ['modelValue', 'ariaLabel'], emits: ['update:modelValue'], setup: (props, { emit }) => () => h('textarea', { 'aria-label': props.ariaLabel, value: props.modelValue, onInput: (event: any) => emit('update:modelValue', event.target.value) }) }),
}));
const state = vi.hoisted(() => ({
  cookies: {} as Record<string, any>,
  responses: {} as Record<string, any>,
  queries: {} as Record<string, any>,
  fetchOptions: {} as Record<string, any>,
  refresh: vi.fn(),
  request: vi.fn(),
  navigate: vi.fn(),
}));
vi.mock("#imports", () => ({
  definePageMeta: () => {},
  useRoute: () => ({query:{}}),
  useCookie: (name:string) => state.cookies[name] ??= ref(null),
  useHead: () => {},
  useFetch: async (url: string | (() => string), options: any = {}) => {
    state.queries[typeof url === "function" ? url() : url] = options.query;
    state.fetchOptions[typeof url === "function" ? url() : url] = options;
    return ({
    data: ref(state.responses[typeof url === "function" ? url() : url]),
    error: ref(null),
    pending: ref(false),
    refresh: state.refresh,
  }); },
  useRequestFetch: () => state.request,
  navigateTo: (...args: unknown[]) => state.navigate(...args),
}));
const course = {
  id: "c1",
  slug: "dialog",
  title: "Dialog",
  summary: "Idei",
  description: "<script>bad()</script>",
  image: "",
  category: "Filosofie",
  audience: "adults",
  instructors: [],
  lessons: [{ id: "l1", title: "Introducere" }],
};
const offering = {
  id: "o1",
  courseId: "c1",
  title: "Primăvară",
  status: "open",
  mode: "online",
  timezone: "Europe/Bucharest",
  capacity: 4,
  availableSeats: 3,
  registrationClosesAt: "",
  registrationMode: "request",
  productId: "",
  sessions: [],
};
const enrollment = {
  id: "e1",
  userId: "alice",
  attendeeName: "Alice",
  guardianConfirmed: false,
  status: "active",
  source: "manual",
  reference: "",
  reason: "",
  createdAt: "",
  updatedAt: "",
  updatedBy: "",
  completedLessonIds: [],
};
async function render(component: any, props: Record<string, any> = {}) {
  const wrapper = mount(
    defineComponent({
      setup: () => () =>
        h(Suspense, {}, { default: () => h(component, props) }),
    }),
  );
  await flushPromises();
  return wrapper;
}
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); state.cookies={};
  state.responses = {};
  state.queries = {};
  state.fetchOptions = {};
  state.refresh.mockReset();
  state.request.mockReset();
  state.navigate.mockReset();
});
describe("courses Vue surface", () => {
  it('quotes paid editions and sends the billing/attendee booking to checkout, never the free join route',async()=>{
    state.responses['/api/courses/v1/catalog/dialog']={course,offerings:[{...offering,productId:'p1'}]};
    state.request.mockResolvedValueOnce({unitAmountMinor:8000,available:true});
    const wrapper=await render(CourseDetail,{slug:'dialog',paidCheckout:true});
    await wrapper.get('input[name=offeringId]').setValue();await flushPromises();
    expect(state.request).toHaveBeenCalledWith('/api/courses/v1/offerings/o1/quote');
    await wrapper.get('input[name=attendeeName]').setValue('Alice');
    for(const key of ['firstName','lastName','email','phone','city','state','postalCode','details'])await wrapper.get(`input[name="billing.${key}"]`).setValue(key==='email'?'buyer@example.invalid':'Test');
    expect(wrapper.get('button[type=submit]').text()).toContain('80');
    state.request.mockResolvedValueOnce({id:'payment-id'});
    await wrapper.get('form').trigger('submit');await flushPromises();
    expect(state.request).toHaveBeenLastCalledWith('/api/courses/v1/offerings/o1/checkout',expect.objectContaining({method:'POST',body:expect.objectContaining({expectedAmountMinor:8000,billing:expect.objectContaining({email:'buyer@example.invalid'}),attendees:expect.any(Array)})}));
    expect(state.navigate).toHaveBeenCalledWith('/cont/plata/payment-id');wrapper.unmount();
  });
  it('explains unavailable sandbox configuration without submitting a booking',async()=>{
    state.responses['/api/courses/v1/catalog/dialog']={course,offerings:[{...offering,productId:'p1'}]};state.request.mockResolvedValueOnce({unitAmountMinor:8000,available:false});
    const wrapper=await render(CourseDetail,{slug:'dialog',paidCheckout:true});await wrapper.get('input[name=offeringId]').setValue();await flushPromises();
    await wrapper.get('form').trigger('submit');await flushPromises();expect(state.request).toHaveBeenCalledTimes(1);expect(wrapper.text()).toContain('Plata online nu este încă disponibilă');wrapper.unmount();
  });

  it('preserves a rejected anonymous registration through sign-in and restores it without auto-submitting',async()=>{
    state.responses['/api/courses/v1/catalog/dialog']={course,offerings:[offering]};
    state.request.mockRejectedValueOnce({statusCode:401});
    let wrapper=await render(CourseDetail,{slug:'dialog'});
    await wrapper.get('input[name=offeringId]').setValue();
    await wrapper.get('input[name=attendeeName]').setValue('Alice');
    await wrapper.get('form').trigger('submit');await flushPromises();
    expect(state.navigate).toHaveBeenCalledWith('/login');expect(state.cookies.redirectTo.value).toBe('/curs/dialog');
    const saved=JSON.parse(sessionStorage.getItem('courses:join-draft:v1')!);expect(saved.draft.attendeeName).toBe('Alice');
    wrapper.unmount();state.request.mockReset();
    wrapper=await render(CourseDetail,{slug:'dialog'});
    expect((wrapper.get('input[name=attendeeName]').element as HTMLInputElement).value).toBe('Alice');
    expect(wrapper.text()).toContain('Am restaurat înscrierea');expect(state.request).not.toHaveBeenCalled();
    state.request.mockResolvedValue({enrollment:{...enrollment,status:'requested'}});
    await wrapper.get('form').trigger('submit');await flushPromises();
    expect(state.request.mock.calls[0][1].body.bookingId).toBe(saved.draft.bookingId);
    expect(sessionStorage.getItem('courses:join-draft:v1')).toBeNull();wrapper.unmount();
  });
  it('keeps invitation tokens out of redirects and explicitly claims after login',async()=>{
    history.replaceState({},'', '/cont/invitatie#token=personal-token');
    state.request.mockRejectedValueOnce({statusCode:401});
    let wrapper=await render(CoursesClaimInvitation);
    expect(location.hash).toBe('');
    await wrapper.get('button').trigger('click');await flushPromises();
    expect(wrapper.text()).toContain('Autentifică-te și continuă');
    await wrapper.get('button').trigger('click');
    expect(state.cookies.redirectTo.value).toBe('/cont/invitatie');
    expect(state.navigate).toHaveBeenCalledWith('/login');wrapper.unmount();
    state.request.mockResolvedValue({offeringId:'o1',enrollmentId:'e1'});
    wrapper=await render(CoursesClaimInvitation);
    await wrapper.get('button').trigger('click');await flushPromises();
    expect(state.request).toHaveBeenLastCalledWith('/api/courses/v1/invitations/claim',{method:'POST',body:{token:'personal-token'}});
    expect(state.navigate).toHaveBeenLastCalledWith('/cont/cursuri');expect(sessionStorage.getItem('courses:claim:v1')).toBeNull();wrapper.unmount();
  });
  it('searches accents, keeps selections, clears, and restores keyboard focus in the shared filter', async()=>{
    const value=ref<string[]>([]);
    const wrapper=mount(defineComponent({setup:()=>()=>h(CoursesMultiSelectFilter,{modelValue:value.value,'onUpdate:modelValue':(v:string[])=>value.value=v,name:'demo',label:'Lectori',options:[{value:'a',label:'Ștefan'},{value:'b',label:'Maria'}]})}),{attachTo:document.body});
    await wrapper.get('.multi-trigger').trigger('click');await flushPromises();
    expect(document.activeElement).toBe(wrapper.get('input[type=search]').element);
    await wrapper.get('input[type=search]').setValue('stefan');
    expect(wrapper.findAll('input[type=checkbox]')).toHaveLength(1);
    await wrapper.get('input[value=a]').setValue(true);
    await wrapper.get('input[type=search]').setValue('maria');
    await wrapper.get('input[value=b]').setValue(true);
    expect(value.value).toEqual(['a','b']);expect(wrapper.get('.multi-count').text()).toBe('+1');
    await wrapper.get('input[type=search]').trigger('keydown',{key:'Escape'});
    expect(wrapper.find('.multi-panel').exists()).toBe(false);expect(document.activeElement).toBe(wrapper.get('.multi-trigger').element);
    await wrapper.get('.multi-trigger').trigger('click');await flushPromises();
    expect(wrapper.findAll('input[type=checkbox]')).toHaveLength(2);
    await wrapper.get('.multi-footer button').trigger('click');expect(value.value).toEqual([]);
    document.body.dispatchEvent(new Event('pointerdown',{bubbles:true}));await flushPromises();expect(wrapper.find('.multi-panel').exists()).toBe(false);
    wrapper.unmount();
  });
  it('filters the global attendee directory and persists criteria without duplicate refreshes', async () => {
    const url='/api/admin/courses/attendees';
    state.responses[url]={items:[{id:'e1',courseId:'c1',courseTitle:'Dialog',offeringId:'o1',offeringTitle:'Winter',offeringStatus:'draft',attendeeName:'Ana Demo',attendeeEmail:'demo@example.invalid',userId:'organizer',status:'active',participation:'gift',createdAt:'2026-11-14T10:00:00Z'}],total:1,totalRecords:5,page:1,pages:1,limit:20,courses:[{id:'c1',title:'Dialog'}],offerings:[{id:'o1',courseId:'c1',title:'Winter'}]};
    const wrapper=await render(AttendeeDirectory);
    expect(wrapper.get('table').text()).toContain('Ana Demo');
    expect(wrapper.get('table button').text()).toBe('Gestionează');
    await wrapper.get('[data-filter="status"] .multi-trigger').trigger('click');
    await wrapper.get('input[name="status"][value="active"]').setValue(true);
    await wrapper.get('[data-filter="participation"] .multi-trigger').trigger('click');
    await wrapper.get('input[name="participation"][value="gift"]').setValue(true);
    await wrapper.get('select[name=sort]').setValue('created-desc');
    expect(state.queries[url].value).toMatchObject({status:['active'],participation:['gift'],sort:'created-desc',page:1});
    state.refresh.mockClear();await wrapper.get('select[name=limit]').setValue('10');
    expect(state.refresh).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem('courses-admin:attendees:all:v2')!).filters.limit).toBe(10);
    await wrapper.get('[data-filter="offeringId"] .multi-trigger').trigger('click');
    await wrapper.get('input[name="offeringId"][value="o1"]').setValue(true);
    await wrapper.get('[data-filter="courseId"] .multi-trigger').trigger('click');
    await wrapper.get('input[name="courseId"][value="c1"]').setValue(true);
    expect(state.queries[url].value.offeringId).toEqual([]);
    wrapper.unmount();
  });
  it('uses a two-step editor for accountless creation and direct editing with revisions', async () => {
    const base='/api/admin/courses/catalog/c1';
    state.responses[base]={course};
    state.responses[base+'/editions']={items:[{id:'o1',title:'Edition',status:'open',_rev:'3-roster',capacity:20,counts:{active:1,held:0,requested:0}}],nextCursor:null};
    const wrapper=await render(CoursesEnrollmentEditor,{id:'c1'});
    expect(wrapper.findAll('.roster-steps button').map(b=>b.text())).toEqual(['1Participant','2Înscriere']);
    await wrapper.get('form').trigger('submit');await flushPromises();expect(state.request).not.toHaveBeenCalled();
    await wrapper.get('input[name=attendeeName]').setValue('Alice');
    await wrapper.get('select[name=participation]').setValue('gift');
    expect(wrapper.get('input[name=attendeeEmail]').attributes('required')).toBeDefined();
    await wrapper.get('select[name=participation]').setValue('self');
    await wrapper.get('form').trigger('submit');await flushPromises();
    expect(wrapper.get('[data-step="1"]').element.style.display).not.toBe('none');
    await wrapper.get('input[name=organizerName]').setValue('Organizer');
    await wrapper.get('input[name=organizerEmail]').setValue('organizer@example.invalid');
    await wrapper.get('textarea[name=reason]').setValue('Confirmed by administrator');
    state.request.mockResolvedValueOnce({offering:{_rev:'4-next'},enrollment:{}});
    await wrapper.get('form').trigger('submit');await flushPromises();
    expect(state.request).toHaveBeenLastCalledWith('/api/admin/courses/offerings/o1/enrollments',expect.objectContaining({method:'POST',body:expect.objectContaining({_rev:'3-roster',userId:'',organizerName:'Organizer',organizerEmail:'organizer@example.invalid',attendeeName:'Alice',status:'active'})}));
    wrapper.unmount();
    state.responses['/api/admin/courses/offerings/o1']={offering:{...offering,_rev:'5-roster',enrollments:[enrollment],bookings:[]}};
    const edit=await render(CoursesEnrollmentEditor,{id:'c1',offeringId:'o1',enrollmentId:'e1'});
    expect(edit.get('input[name=attendeeName]').element.value).toBe('Alice');
    expect(edit.find('input[name=accountSearch]').exists()).toBe(false);
    expect(edit.get('.roster-activity').text()).toContain('Activitate');
    await edit.get('form').trigger('submit');await flushPromises();
    await edit.get('select[name=status]').setValue('cancelled');
    await edit.get('textarea[name=reason]').setValue('Attendee requested cancellation');
    state.request.mockResolvedValueOnce({offering:{_rev:'6-next'},enrollment:{}});
    await edit.get('form').trigger('submit');await flushPromises();
    expect(state.request).toHaveBeenLastCalledWith('/api/admin/courses/offerings/o1/enrollments/e1',expect.objectContaining({method:'PUT',body:expect.objectContaining({_rev:'5-roster',status:'cancelled'})}));
    edit.unmount();
  });

  it('opens the shared modal directly from the attendee directory and closes it',async()=>{
    const show=vi.fn(function(this:HTMLDialogElement){this.setAttribute('open','');});
    const close=vi.fn(function(this:HTMLDialogElement){this.removeAttribute('open');this.dispatchEvent(new Event('close'));});
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:show});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:close});
    state.responses['/api/admin/courses/attendees']={items:[{...enrollment,courseId:'c1',courseTitle:'Dialog',offeringId:'o1',offeringTitle:'Edition',offeringStatus:'open'}],total:1,totalRecords:1,page:1,pages:1,limit:20,courses:[{id:'c1',title:'Dialog'}],offerings:[]};
    state.responses['/api/admin/courses/catalog/c1']={course};
    state.responses['/api/admin/courses/catalog/c1/editions']={items:[],nextCursor:null};
    state.responses['/api/admin/courses/offerings/o1']={offering:{...offering,_rev:'4-rev',enrollments:[enrollment]}};
    const wrapper=await render(AttendeeDirectory);
    await wrapper.get('table button').trigger('click');await flushPromises();
    expect(show).toHaveBeenCalledOnce();expect(wrapper.get('input[name=attendeeName]').element.value).toBe('Alice');
    await wrapper.get('.roster-close').trigger('click');await flushPromises();
    expect(close).toHaveBeenCalledOnce();expect(wrapper.find('dialog').exists()).toBe(false);
    wrapper.unmount();delete (HTMLDialogElement.prototype as any).showModal;delete (HTMLDialogElement.prototype as any).close;
  });

  it('generates an enrollment payment link with a revision and configured public origin', async () => {
    const endpoint='/api/admin/courses/offerings/o1/enrollments/e1/payment-link';
    state.responses[endpoint]=null;
    const wrapper=await render(CoursesPaymentLink,{offeringId:'o1',enrollmentId:'e1',revision:'3-current',source:'manual'});
    state.request.mockResolvedValueOnce({id:'link-id',token:'signed-token',title:'Course',amountMinor:8000,state:'open',expiresAt:'2099-01-01T00:00:00Z',publicBaseUrl:'https://public.example',fulfilled:false});
    await wrapper.findAll('button').find(b=>b.text()==='Generează link de plată')!.trigger('click');await flushPromises();
    expect(state.request).toHaveBeenCalledWith(endpoint,expect.objectContaining({method:'POST',body:{_rev:'3-current',days:7}}));
    expect(wrapper.get('input[readonly]').element.value).toBe('https://public.example/plata/inscriere/link-id#token=signed-token');
    expect(wrapper.text()).toContain('În așteptarea plății');
    expect(wrapper.findAll('button').some(b=>b.text()==='Copiază linkul')).toBe(true);
    wrapper.unmount();
  });

  it('opens lector create/edit in a modal, preserves revision on save and closes after success', async () => {
    const show=vi.fn(function(this: HTMLDialogElement) { this.setAttribute('open',''); });
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:show});
    const close=vi.fn(function(this: HTMLDialogElement) { this.removeAttribute('open'); });
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:close});
    const instructor={id:'i1',_rev:'3-current',name:'Lector Test',biography:'Bio',image:'',status:'published'};
    state.responses['/api/admin/courses/instructors']={items:[instructor],nextCursor:null};
    const wrapper=await render(CoursesInstructors);
    expect(wrapper.get('dialog').attributes('open')).toBeUndefined();
    await wrapper.get('button[aria-label="Editează Lector Test"]').trigger('click');
    expect(show).toHaveBeenCalledOnce();
    expect(wrapper.get('input[name=name]').element.value).toBe('Lector Test');
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'lector.svg', {type:'image/svg+xml'});
    const upload = wrapper.get('input[name=illustration]');
    Object.defineProperty(upload.element, 'files', {configurable:true,value:[svg]});
    state.request.mockResolvedValueOnce({success:true,data:{url:'https://example.com/lector.svg'}});
    await upload.trigger('change'); await flushPromises();
    expect(state.request).toHaveBeenCalledWith('/api/imagekit/upload',expect.objectContaining({method:'POST',body:expect.any(FormData)}));
    expect(wrapper.get('input[name=image]').element.value).toBe('https://example.com/lector.svg');
    state.request.mockResolvedValue({instructor});
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(state.request).toHaveBeenCalledWith('/api/admin/courses/instructors/i1',expect.objectContaining({method:'PUT',body:expect.objectContaining({_rev:'3-current'})}));
    expect(wrapper.get('dialog').attributes('open')).toBeUndefined();
    await wrapper.get('.instructors-toolbar button').trigger('click');
    expect(wrapper.get('input[name=name]').element.value).toBe('');
    await wrapper.get('[aria-label="Închide editorul"]').trigger('click');
    expect(wrapper.get('dialog').attributes('open')).toBeUndefined();
    wrapper.unmount(); delete (HTMLDialogElement.prototype as any).showModal; delete (HTMLDialogElement.prototype as any).close;
  });
  it('restores filters and page, persists changes, and offers top navigation', async () => {
    const url='/api/admin/courses/catalog/table';
    localStorage.setItem('courses-admin:catalog:v1', JSON.stringify({version:1,filters:{categories:['Filosofie'],search:'dialog',limit:10},page:2}));
    state.responses[url]={items:[],total:19,catalogTotal:19,page:2,pages:2,limit:10,facets:{instructors:[],categories:['Filosofie','Istorie']}};
    const wrapper=await render(CoursesAdminList);
    expect(state.queries[url].value).toMatchObject({categories:['Filosofie'],search:'dialog',limit:10,page:2});
    expect(wrapper.get('input[name=search]').element.value).toBe('dialog');
    await wrapper.get('button[aria-label="Pagina anterioară"]').trigger('click');
    expect(JSON.parse(localStorage.getItem('courses-admin:catalog:v1')!).page).toBe(1);
    await wrapper.get('[data-filter=categories] .multi-trigger').trigger('click');
    await wrapper.get('input[value="Istorie"]').setValue(true);
    expect(state.queries[url].value.categories).toEqual(['Filosofie','Istorie']);
    await wrapper.get('input[name=categoriesSearch]').setValue('istorie');
    expect(wrapper.findAll('input[type=checkbox]')).toHaveLength(1);
    await wrapper.get('input[name=categoriesSearch]').trigger('keydown',{key:'Escape'});
    expect(wrapper.find('[data-filter=categories] .multi-panel').exists()).toBe(false);
    expect(JSON.parse(localStorage.getItem('courses-admin:catalog:v1')!).filters.categories).toEqual(['Filosofie','Istorie']);
    wrapper.unmount();
  });
  it("shows edition counts and lectors and sends filter, sort, and fuzzy search criteria", async () => {
    const url='/api/admin/courses/catalog/table';
    state.responses[url]={items:[{...course, lessonCount:0, instructors:[{id:'i1',name:'Theodor Paleologu'}],schedule:{id:'o1',title:'Ediția de iarnă',startsAt:'2027-01-01T10:00:00Z',endsAt:'2027-01-03T12:00:00Z',timezone:'Europe/Bucharest',days:2,mode:'online'},editionCount:2,upcomingCount:1}],total:1,catalogTotal:19,page:1,pages:1,limit:20,facets:{instructors:[{id:'i1',name:'Theodor Paleologu'}],categories:['Filosofie']}};
    const wrapper=await render(CoursesAdminList);
    expect(wrapper.get('table').text()).toContain('Theodor Paleologu');
    expect(wrapper.find('time').exists()).toBe(false);
    expect(wrapper.get('a[href="/admin/courses/offerings?course=c1"]').text()).toBe('2 ediții');
    expect(wrapper.get('.catalog-upcoming').text()).toBe('1 viitoare');
    expect(wrapper.findAll('option').map(o=>o.attributes('value'))).not.toContain('days-desc');
    await wrapper.get('[data-filter="instructor"] .multi-trigger').trigger('click');
    await wrapper.get('input[name="instructor"][value="i1"]').setValue(true);
    await wrapper.get('select[name=sort]').setValue('title-desc');
    expect(state.queries[url].value).toMatchObject({instructor:['i1'],sort:'title-desc',page:1});
    await wrapper.get('input[name=search]').setValue('paleolgu');
    await wrapper.get('form').trigger('submit');
    expect(state.queries[url].value.search).toBe('paleolgu');
    await wrapper.findAll('button').find(b=>b.text().startsWith('Resetează filtrele'))!.trigger('click');
    expect(state.queries[url].value).toMatchObject({instructor:[],search:'',sort:'relevance'});
    wrapper.unmount();
  });
  it("batches page-size and filter resets through one refresh and exposes navigation", async () => {
    const url='/api/admin/courses/catalog/table';
    state.responses[url]={items:[],total:19,catalogTotal:19,page:2,pages:2,limit:10,facets:{instructors:[],categories:[]}};
    const wrapper=await render(CoursesAdminList);
    expect(state.fetchOptions[url]).toMatchObject({key:'courses-admin-catalog-table',watch:false});
    expect(wrapper.get('[aria-current=page]').text()).toBe('2');
    expect(wrapper.get('button[aria-label="Ultima pagină"]').attributes('disabled')).toBeDefined();
    await wrapper.get('button[aria-label="Pagina 1"]').trigger('click');
    state.refresh.mockClear();
    await wrapper.get('select[name=limit]').setValue('50');
    expect(state.refresh).toHaveBeenCalledTimes(1);
    expect(state.queries[url].value).toMatchObject({page:1,limit:50});
    wrapper.unmount();
  });
  it("compiles every Vue script and template and guards every admin page", () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "../app");
    function visit(dir: string): string[] {
      return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? visit(resolve(dir, entry.name))
          : entry.name.endsWith(".vue")
            ? [resolve(dir, entry.name)]
            : [],
      );
    }
    const files = visit(root);
    expect(files.length).toBeGreaterThanOrEqual(12);
    for (const filename of files) {
      const source = readFileSync(filename, "utf8");
      const parsed = parse(source, { filename });
      expect(parsed.errors, filename).toEqual([]);
      const script = compileScript(parsed.descriptor, { id: filename });
      const template = compileTemplate({
        source: parsed.descriptor.template!.content,
        filename,
        id: filename,
        compilerOptions: { bindingMetadata: script.bindings },
      });
      expect(template.errors, filename).toEqual([]);
      if (!filename.endsWith("CoursesRichText.vue")) expect(source).not.toContain("v-html");
      expect(source).not.toContain("#products");
      if (filename.includes("/pages/admin/")) {
        expect(source).toMatch(/authAllowedRoles:\s*\[["']admin["']\]/);
        expect(source).toMatch(
          /middleware:\s*\[["']auth["'],\s*["']role-auth["']\]/,
        );
      }
    }
  });
  it("renders custom catalog URLs and exposes only public lesson titles", async () => {
    state.responses["/api/courses/v1/catalog"] = {
      items: [course],
      nextCursor: "next",
    };
    const wrapper = await render(CoursesCatalog, {
      courseBasePath: "/explore",
    });
    expect(wrapper.get("h2 a").attributes("href")).toBe("/explore/dialog");
    expect(wrapper.text()).toContain("Pagina următoare");
    expect(wrapper.find("input[name=search]").exists()).toBe(true);
    wrapper.unmount();
  });
  it("sanitizes course prose and submits only attendee information for a request", async () => {
    state.responses["/api/courses/v1/catalog/dialog"] = {
      course,
      offerings: [offering],
    };
    state.request.mockResolvedValue({
      enrollment: { ...enrollment, status: "requested" },
    });
    const wrapper = await render(CourseDetail, { slug: "dialog" });
    expect(wrapper.find("script").exists()).toBe(false);
    expect(wrapper.text()).not.toContain("bad()");
    expect(wrapper.text()).toContain("nu reprezintă o plată");
    await wrapper.get("input[name=offeringId]").setValue();
    await wrapper.get("input[name=attendeeName]").setValue("Alice");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(state.request).toHaveBeenCalledWith(
      "/api/courses/v1/offerings/o1/enrollments",
      {
        method: "POST",
        body: { attendees: [{attendeeName:"Alice",guardianConfirmed:false,participation:"self",attendeeEmail:"",giftMessage:""}], bookingId:expect.any(String) },
      },
    );
    expect(wrapper.text()).toContain("Un administrator trebuie să confirme");
    wrapper.unmount();
  });
  it("loads private material only when selecting an active enrollment and scopes progress", async () => {
    state.responses["/api/courses/v1/me"] = {
      items: [
        {
          offeringId: "o1",
          offeringTitle: "Primăvară",
          courseId: "c1",
          courseTitle: "Dialog",
          courseSlug: "dialog",
          enrollment,
        },
      ],
      nextCursor: null,
    };
    state.request
      .mockResolvedValueOnce({
        course,
        offering,
        enrollment,
        lessons: [
          {
            id: "l1",
            title: "Privat",
            content: "Private body",
            published: true,
          },
        ],
        sessions: [
          {
            id: "s1",
            title: "Întâlnire",
            startsAt: "2027-01-01T12:00:00Z",
            endsAt: "2027-01-01T13:00:00Z",
            meetingUrl: "javascript:alert(1)",
            location: "",
          },
        ],
      })
      .mockResolvedValueOnce({
        enrollment: { ...enrollment, completedLessonIds: ["l1"] },
      });
    const wrapper = await render(CoursesMyLearning);
    expect(wrapper.text()).not.toContain("Private body");
    expect(state.request).not.toHaveBeenCalled();
    await wrapper.get("button").trigger("click");
    await flushPromises();
    expect(state.request).toHaveBeenCalledWith(
      "/api/courses/v1/offerings/o1/access",
      { query: { enrollmentId: "e1" } },
    );
    expect(wrapper.text()).toContain("Private body");
    expect(wrapper.find("a").exists()).toBe(false);
    await wrapper.get("[aria-pressed]").trigger("click");
    await flushPromises();
    expect(state.request).toHaveBeenLastCalledWith(
      "/api/courses/v1/offerings/o1/progress",
      {
        method: "PUT",
        query: { enrollmentId: "e1" },
        body: { lessonId: "l1", completed: true },
      },
    );
    expect(wrapper.get("[aria-pressed]").attributes("aria-pressed")).toBe(
      "true",
    );
    wrapper.unmount();
  });
  it("sends the loaded revision when editing and keeps a stale-revision error visible", async () => {
    state.responses["/api/admin/courses/catalog/c1"] = {
      course: {
        ...course,
        _rev: "4-current",
        status: "draft",
        instructorIds: [],
        lessons: [],
        sourceUrl: "",
      },
    };
    state.responses["/api/admin/courses/instructors"] = {
      items: [],
      nextCursor: null,
    };
    state.request.mockRejectedValue({
      statusCode: 409,
      data: { data: { errors: {} } },
    });
    const wrapper = await render(CoursesCourseEditor, { id: "c1" });
    await wrapper.get("input[name=title]").setValue("Titlu nou");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(state.request.mock.calls[0][1].body).toMatchObject({
      _rev: "4-current",
      title: "Titlu nou",
    });
    expect(wrapper.get("[role=alert]").text()).toContain("Reîncărcați pagina");
    wrapper.unmount();
  });
  it("uses the new offering revision for the next roster edit and preserves unsaved offering fields", async () => {
    const persisted = {
      ...offering,
      _rev: "2-before",
      enrollments: [enrollment],
    };
    state.responses["/api/admin/courses/offerings/o1"] = {
      offering: persisted,
    };
    state.responses["/api/admin/courses/catalog"] = {
      items: [course],
      nextCursor: null,
    };
    state.request
      .mockResolvedValueOnce({
        offering: { ...persisted, _rev: "3-after" },
        enrollment,
      })
      .mockResolvedValueOnce({
        offering: { ...persisted, _rev: "4-after" },
        enrollment,
      });
    const wrapper = await render(CoursesOfferingEditor, { id: "o1" });
    await wrapper.get("input[name=title]").setValue("Unsaved title");
    const rosterForm = wrapper.findAll("form")[1]!;
    await rosterForm
      .get("input[name=reason]")
      .setValue("Verified payment reference");
    await rosterForm.get("input[name=guardianConfirmed]").setValue(true);
    await rosterForm.trigger("submit");
    await flushPromises();
    expect(state.request.mock.calls[0][1].body).toMatchObject({
      _rev: "2-before",
      reason: "Verified payment reference",
      guardianConfirmed: true,
    });
    expect(
      (wrapper.get("input[name=title]").element as HTMLInputElement).value,
    ).toBe("Unsaved title");
    await rosterForm.get("input[name=reason]").setValue("Second review");
    await rosterForm.trigger("submit");
    await flushPromises();
    expect(state.request.mock.calls[1][1].body).toMatchObject({
      _rev: "3-after",
      reason: "Second review",
    });
    wrapper.unmount();
  });
  it("loads another selector page without losing the already selected instructor", async () => {
    state.responses["/api/admin/courses/catalog/c1"] = { course: { ...course, _rev: "1-current", status: "draft", instructorIds: ["i1"], lessons: [], sourceUrl: "" } };
    state.responses["/api/admin/courses/instructors"] = { items: [{ id: "i1", name: "First" }], nextCursor: "next-instructors" };
    state.request.mockResolvedValue({ items: [{ id: "i2", name: "Second" }], nextCursor: null });
    const wrapper = await render(CoursesCourseEditor, { id: "c1" });
    await wrapper.findAll("button").find(button => button.text() === "Încarcă mai mulți lectori")!.trigger("click");
    await flushPromises();
    expect(state.request).toHaveBeenCalledWith("/api/admin/courses/instructors", { query: { cursor: "next-instructors", limit: 50 } });
    expect(wrapper.findAll('input[name="instructorIds"]')).toHaveLength(2);
    expect((wrapper.get('input[value="i1"]').element as HTMLInputElement).checked).toBe(true);
    wrapper.unmount();
  });
  it("rejects unsafe meeting URL protocols", () => {
    expect(coursesSafeLink("javascript:alert(1)")).toBeUndefined();
    expect(coursesSafeLink("data:text/html,bad")).toBeUndefined();
    expect(coursesSafeLink("https://meet.example.org/room")).toBe(
      "https://meet.example.org/room",
    );
  });
});
