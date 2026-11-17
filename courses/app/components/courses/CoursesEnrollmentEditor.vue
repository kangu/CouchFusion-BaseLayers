<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount, nextTick, useId, onMounted } from 'vue';
import { useFetch } from '#imports';
import CoursesBookingInvoice from './CoursesBookingInvoice.vue';
import CoursesPaymentLink from './CoursesPaymentLink.vue';
import { freshCoursesData } from '../../utils/courses-fetch';
import { useCoursesMutation } from '../../utils/courses-ui';
import { coursesEnrollmentLabels as labels } from '../../../utils/admin-attendees';
import type { CoursesRosterRow, CoursesRosterEdition } from '../../../utils/admin-attendees';
import type { Course, CoursesPage, EnrollmentStatus } from '../../../utils/types';
const props=defineProps<{id:string;offeringId?:string;enrollmentId?:string;bookingId?:string}>();
const emit=defineEmits<{close:[];saved:[];busy:[boolean]}>();
const base=`/api/admin/courses/catalog/${encodeURIComponent(props.id)}`;
const {data:course}=await useFetch<{course:Course}>(base,{getCachedData:freshCoursesData});
const {data:editions,error:editionError,refresh:refreshEditions}=await useFetch<CoursesPage<CoursesRosterEdition>>(`${base}/editions`,{query:{limit:50},getCachedData:freshCoursesData});
const edition=ref(props.offeringId||'');
const {data:loaded,error:loadError}=await useFetch<{offering:import('../../../utils/types').Offering}>(()=>`/api/admin/courses/offerings/${encodeURIComponent(props.offeringId||'')}`,{immediate:!!props.offeringId,getCachedData:freshCoursesData});
const {request,busy,errors,summary,notice,run}=useCoursesMutation();
watch(busy,value=>emit('busy',value));
const fresh=()=>({userId:'',attendeeName:'',status:'active' as EnrollmentStatus,guardianConfirmed:false,reason:'',reference:'',organizerName:'',organizerEmail:'',participation:'self',attendeeEmail:'',giftMessage:''});
const form=ref(fresh()), selected=ref<CoursesRosterRow|null>(null),adding=ref(false),targetEdition=ref('');
const fieldId=useId(),editorHeading=ref<HTMLElement|null>(null),accountLoading=ref(false);
const missingEnrollment=ref(false);
const step=ref(0),editorForm=ref<HTMLFormElement|null>(null);
const steps=['Participant','Înscriere'];
async function showStep(index:number){
 step.value=index;await nextTick();
 editorForm.value?.querySelector<HTMLElement>(`[data-step="${index}"] legend`)?.focus();
}
async function validateStep(index:number){
 const fields=editorForm.value?.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>(`[data-step="${index}"] input,[data-step="${index}"] select,[data-step="${index}"] textarea`);
 const invalid=Array.from(fields??[]).find(field=>!field.disabled&&!field.checkValidity());
 if(!invalid)return true;
 await showStep(index);invalid.focus();invalid.reportValidity();return false;
}
async function goToStep(index:number){
 if(busy.value)return;
 if(!selected.value&&index>step.value){
  for(let current=0;current<index;current++)if(!await validateStep(current))return;
 }
 await showStep(index);
}
async function submitWizard(){
 if(busy.value)return;
 if(step.value<1){await goToStep(step.value+1);return;}
 for(let current=0;current<steps.length;current++)if(!await validateStep(current))return;
 await save();
}
const chosenEdition=computed(()=>editions.value?.items.find(e=>e.id===targetEdition.value));
const needsGuardian=computed(()=>course.value?.course.audience==='children');
const statusHelp=computed(()=>({active:'Participantul ocupă un loc și primește acces la curs.',held:'Locul este rezervat, dar accesul la curs nu este încă activ.',requested:'Solicitarea așteaptă confirmarea; nu ocupă un loc.',cancelled:'Înscrierea este anulată; locul este eliberat și accesul oprit.',revoked:'Accesul este retras și locul este eliberat.'}[form.value.status]));
async function focusEditor(event?:Event){await nextTick();editorHeading.value?.focus({preventScroll:true});editorHeading.value?.scrollIntoView?.({block:'nearest'});}
function closeEditor(){emit('close');}
const accountSearch=ref(''),accounts=ref<Array<{id:string;label:string}>>([]),accountError=ref(''),accountMore=ref(false);
let timer:ReturnType<typeof setTimeout>|undefined,seq=0;
watch(accountSearch,value=>{
 clearTimeout(timer);const current=++seq;form.value.userId='';accounts.value=[];accountMore.value=false;accountError.value='';accountLoading.value=false;
 if(value.trim().length<2)return;
 accountLoading.value=true;timer=setTimeout(async()=>{try{const r=await request<{items:typeof accounts.value;hasMore:boolean}>('/api/admin/courses/accounts',{query:{search:value.trim()}});if(current===seq){accounts.value=r.items;accountMore.value=r.hasMore;}}catch{if(current===seq)accountError.value='Conturile nu au putut fi încărcate. Modifică textul pentru a reîncerca.';}finally{if(current===seq)accountLoading.value=false;}},250);
});
onBeforeUnmount(()=>{clearTimeout(timer);seq++;});
function add(event?:Event){step.value=0;accountSearch.value='';accounts.value=[];accountError.value='';accountMore.value=false;selected.value=null;adding.value=true;form.value=fresh();if(props.bookingId){const b=loaded.value?.offering.bookings?.find(b=>b.id===props.bookingId);if(b){form.value.userId=b.organizer.userId;form.value.organizerName=b.organizer.name;form.value.organizerEmail=b.organizer.email;form.value.participation='guest';}}targetEdition.value=edition.value||editions.value?.items.find(e=>e.status!=='cancelled')?.id||'';errors.value={};notice.value='';void focusEditor(event);}
function edit(row:CoursesRosterRow,event?:Event){step.value=0;selected.value=row;adding.value=false;targetEdition.value=row.offeringId;form.value={...fresh(),...row.enrollment,reason:''};errors.value={};notice.value='';void focusEditor(event);}
async function reload(){await refreshEditions();}
async function moreEditions(){if(!editions.value?.nextCursor)return;const r=await run(()=>request<CoursesPage<CoursesRosterEdition>>(`${base}/editions`,{query:{limit:50,cursor:editions.value!.nextCursor}}));if(r)editions.value={items:[...editions.value.items,...r.items],nextCursor:r.nextCursor};}
async function save(){
 if(paymentPending.value)return;
 const row=selected.value,offering=editions.value?.items.find(e=>e.id===targetEdition.value);
 const rev=row?row._rev:loaded.value?.offering.id===targetEdition.value?loaded.value.offering._rev:offering?._rev;if(!rev)return;
 const result=await run(()=>request(`/api/admin/courses/offerings/${encodeURIComponent(targetEdition.value)}/enrollments${row?'/'+encodeURIComponent(row.enrollment.id):''}`,{method:row?'PUT':'POST',body:row?{_rev:rev,status:form.value.status,reason:form.value.reason,guardianConfirmed:form.value.guardianConfirmed,attendeeName:form.value.attendeeName,attendeeEmail:form.value.attendeeEmail,participation:form.value.participation,giftMessage:form.value.giftMessage}:{...form.value,...(props.bookingId?{bookingId:props.bookingId}:{}),_rev:rev}}));
 if(result){emit('saved');emit('close');}
}
const booking=computed(()=>loaded.value?.offering.bookings?.find(b=>b.id===(selected.value?.enrollment.bookingId||props.bookingId)));
const paymentPending=computed(()=>booking.value?.payment.state==='pending');
onMounted(()=>{
 if(props.enrollmentId){const o=loaded.value?.offering,e=o?.enrollments.find(e=>e.id===props.enrollmentId);if(o&&e)edit({offeringId:o.id,offeringTitle:o.title,offeringStatus:o.status,_rev:o._rev!,enrollment:e});else missingEnrollment.value=true;}
 else add();
});
</script>
<template>
<p v-if="loadError||missingEnrollment" role="alert">Înscrierea nu a putut fi încărcată. <button type="button" @click="closeEditor">Închide</button></p>
 <section v-if="adding || selected" class="roster-editor" :aria-labelledby="`${fieldId}-heading`">
  <header class="roster-editor-head"><div><p class="roster-kicker">{{selected?'Înscriere existentă':'Înscriere nouă'}}</p><h2 :id="`${fieldId}-heading`" ref="editorHeading" tabindex="-1">{{selected?`Modifică · ${selected.enrollment.attendeeName}`:'Adaugă participant'}}</h2><p>Completează câmpurile marcate cu *. Restul sunt opționale.</p></div><button type="button" class="roster-close" :disabled="busy" @click="closeEditor">Închide</button></header>
  <div v-if="Object.keys(errors).length" ref="summary" class="roster-errors" role="alert" tabindex="-1"><strong>Verifică datele înscrierii</strong><p v-for="(message,key) in errors" :key="key">{{message}}</p><button type="button" @click="async()=>{await reload();closeEditor();}">Reîncarcă lista</button></div>
  <nav class="roster-steps" aria-label="Pașii înscrierii"><button v-for="(label,index) in steps" :key="label" type="button" :aria-current="step===index?'step':undefined" :disabled="busy" @click="goToStep(index)"><span>{{index+1}}</span>{{label}}</button></nav>
  <form ref="editorForm" aria-label="Înscriere participant" novalidate @submit.prevent="submitWizard">
   <fieldset v-show="step===0" data-step="0" class="roster-section" :disabled="busy||paymentPending"><legend tabindex="-1">Datele participantului</legend>
    <p class="roster-section-help">Persoana care participă la curs poate fi diferită de organizator.</p>
    <div class="roster-fields">
     <label :for="`${fieldId}-name`">Numele participantului *<input :id="`${fieldId}-name`" v-model="form.attendeeName" name="attendeeName" required maxlength="200" autocomplete="off" :aria-invalid="Boolean(errors.attendeeName)" /></label>
     <label :for="`${fieldId}-kind`">Tipul participării<select :id="`${fieldId}-kind`" v-model="form.participation" name="participation"><option value="self">Organizatorul participă</option><option value="gift">Cadou pentru altcineva</option><option value="guest">Invitat suplimentar</option></select></label>
    </div>
    <label :for="`${fieldId}-email`">Email participant {{form.participation==='gift'?'*':'(opțional)'}}<input :id="`${fieldId}-email`" v-model="form.attendeeEmail" name="attendeeEmail" type="email" maxlength="254" :required="form.participation==='gift'" :aria-invalid="Boolean(errors.attendeeEmail)" :aria-describedby="`${fieldId}-email-help`" /></label>
    <p :id="`${fieldId}-email-help`" class="roster-hint">{{form.participation==='gift'?'Adresa destinatarului cadoului. Este necesară pentru comunicarea înscrierii și invitația de acces.':'Folosește adresa participantului, dacă diferă de cea a organizatorului.'}}</p>
    <div v-if="form.participation==='gift'" class="roster-optional"><label :for="`${fieldId}-gift`">Mesaj cadou (opțional)<textarea :id="`${fieldId}-gift`" v-model="form.giftMessage" name="giftMessage" maxlength="1000" rows="3" placeholder="Mesajul care însoțește cadoul" /></label></div>
    <div v-if="needsGuardian||form.guardianConfirmed" class="roster-guardian"><label class="roster-check"><input v-model="form.guardianConfirmed" name="guardianConfirmed" type="checkbox" :required="needsGuardian&&['active','held'].includes(form.status)" /><span>Reprezentant legal verificat <strong v-if="needsGuardian">*</strong></span></label><p class="roster-hint">Pentru copii, verifică acordul reprezentantului legal înainte de a confirma sau rezerva locul.</p></div>
   </fieldset>
   <fieldset v-show="step===1" data-step="1" class="roster-section" :disabled="busy||paymentPending"><legend tabindex="-1">Ediție și organizator</legend>
    <p class="roster-section-help">Alege ediția și persoana care organizează înscrierea. Contul este opțional.</p>
    <div v-if="selected||bookingId" class="roster-context"><div><span>Ediție</span><strong>{{selected?.offeringTitle||loaded?.offering.title}}</strong></div><div><span>Cont organizator</span><strong>{{booking?.organizer.name||selected?.enrollment.userId||'Fără cont'}}</strong><small>Contul organizatorului nu se schimbă la editare.</small></div></div>
    <template v-else>
     <label :for="`${fieldId}-edition`">Ediție *<select :id="`${fieldId}-edition`" v-model="targetEdition" name="targetEdition" required><option value="" disabled>Selectează ediția</option><option v-for="e in editions?.items" :key="e.id" :value="e.id" :disabled="e.status==='cancelled'">{{e.title}}</option></select></label>
     <button v-if="editions?.nextCursor" type="button" @click="moreEditions">Încarcă mai multe ediții</button>
     <p v-if="chosenEdition" class="roster-hint">{{Math.max(0,chosenEdition.capacity-chosenEdition.counts.active-chosenEdition.counts.held)}} locuri disponibile din {{chosenEdition.capacity}}.</p>
     <div v-if="!form.userId" class="roster-fields"><label>Nume organizator *<input v-model="form.organizerName" name="organizerName" required maxlength="200" /></label><label>Email organizator *<input v-model="form.organizerEmail" name="organizerEmail" type="email" required maxlength="254" /></label></div>
     <details><summary>Asociază un cont existent (opțional)</summary><div class="roster-fields">
      <label :for="`${fieldId}-search`">Caută organizatorul<input :id="`${fieldId}-search`" v-model="accountSearch" name="accountSearch" type="search" autocomplete="off" placeholder="Email sau numele contului" :aria-describedby="`${fieldId}-account-help`" /></label>
      <label :for="`${fieldId}-account`">Cont organizator (opțional)<select :id="`${fieldId}-account`" v-model="form.userId" name="userId" :aria-invalid="Boolean(errors.userId)" :aria-busy="accountLoading"><option value="">{{accountLoading?'Se caută…':accounts.length?'Selectează contul':'Caută mai întâi un cont'}}</option><option v-for="a in accounts" :key="a.id" :value="a.id">{{a.label}}</option></select></label>
     </div>
     </details><p :id="`${fieldId}-account-help`" class="roster-hint">Introdu minimum 2 caractere, apoi selectează contul existent. Pentru cadouri și invitați, acesta este contul persoanei care oferă înscrierea.</p>
     <p v-if="accountLoading" role="status" class="roster-hint">Se caută conturile…</p><p v-else-if="accountError" role="alert">{{accountError}}</p><p v-else-if="accountSearch.trim().length>=2&&!accounts.length" role="status" class="roster-hint">Niciun cont găsit. Verifică începutul adresei de email.</p><p v-if="accountMore" class="roster-hint">Mai există rezultate. Completează căutarea pentru a găsi contul potrivit.</p>
    </template>
   </fieldset>
   <fieldset v-show="step===1" data-step="1" class="roster-section" :disabled="busy||paymentPending"><legend tabindex="-1">Confirmarea înscrierii</legend>
    <div class="roster-fields roster-confirmation">
     <div><label :for="`${fieldId}-status`">Stare<select :id="`${fieldId}-status`" v-model="form.status" name="status" :aria-describedby="`${fieldId}-status-help`"><option v-for="(label,key) in labels" :key="key" :value="key">{{label}}</option></select></label><p :id="`${fieldId}-status-help`" class="roster-hint" aria-live="polite">{{statusHelp}}</p></div>
     <label :for="`${fieldId}-reason`">{{selected?'Motivul modificării':'Motivul înscrierii'}} *<textarea :id="`${fieldId}-reason`" v-model="form.reason" name="reason" required maxlength="1000" rows="3" :aria-invalid="Boolean(errors.reason)" placeholder="De exemplu: înscriere confirmată telefonic" /><small class="roster-hint">Notă internă, pentru istoricul administrării.</small></label>
    </div>
   </fieldset>

   <footer class="roster-editor-actions"><p role="status">Pasul {{step+1}} din {{steps.length}} · {{steps[step]}}</p><button type="button" :disabled="busy" @click="closeEditor">Anulează</button><button v-if="step>0" type="button" :disabled="busy" @click="goToStep(step-1)">Înapoi</button><button type="submit" class="roster-save" :disabled="busy||(step===1&&paymentPending)">{{busy?'Se salvează…':step<1?'Continuă':selected?'Salvează modificările':'Adaugă participantul'}}</button></footer>
  </form>
  <details v-if="selected" class="roster-activity" open><summary>Activitate · Plăți și comunicare</summary>
   <dl><div><dt>Înscriere</dt><dd>{{labels[selected.enrollment.status]}}</dd></div><div><dt>Plată</dt><dd>{{({unpaid:'Neplătit',pending:'În curs',paid:'Plătit',review:'De verificat'} as Record<string,string>)[booking?.payment.state||'unpaid']}}</dd></div><div><dt>Notificare</dt><dd>{{(selected.enrollment.emailVersion||0)>(selected.enrollment.emailDeliveredVersion||0)?'În așteptarea trimiterii':'Fără notificări în așteptare'}}</dd></div></dl>
   <p v-if="paymentPending" role="status">Plata este în curs. Editarea redevine disponibilă după confirmare.</p>
   <CoursesBookingInvoice v-if="booking" :offering-id="selected.offeringId" :booking-id="booking.id" />
   <CoursesPaymentLink :key="selected.enrollment.id" :offering-id="selected.offeringId" :enrollment-id="selected.enrollment.id" :revision="selected._rev" :source="selected.enrollment.source" />
  </details>
 </section>
</template>
<style scoped>
.roster-activity{padding:1.5rem;border-top:1px solid var(--aw-line,#dce3dd)}.roster-activity summary{cursor:pointer;font-weight:600}.roster-activity dl{display:flex;gap:1.5rem;flex-wrap:wrap}.roster-activity dt{font-size:.8rem;color:var(--aw-muted,#657068)}.roster-activity dd{margin:0;font-size:.9rem}

.roster-payment-section{padding:0 1.5rem 1.5rem}.roster-payment-section :deep(.payment-link){margin-top:0}
.roster-steps{display:flex;overflow-x:auto;gap:.35rem;padding:.75rem 1.5rem;border-bottom:1px solid var(--aw-line,#dce3dd);background:var(--aw-sunken,#f5f7f4)}
.roster-editor .roster-steps button{position:relative;display:flex;align-items:center;justify-content:center;gap:.65rem;flex:1 0 auto;border:0;border-radius:6px;background:transparent;color:var(--aw-muted,#657068);padding:.75rem 1rem;font-size:.85rem;white-space:nowrap;min-height:48px}
.roster-steps button span{display:grid;place-items:center;width:1.5rem;height:1.5rem;border:1px solid currentColor;border-radius:50%;font-size:.75rem;font-variant-numeric:tabular-nums}
.roster-editor .roster-steps button[aria-current=step]{color:var(--aw-accent,#245e49);background:var(--aw-surface,#fff)}
.roster-steps button[aria-current=step]::after{content:'';position:absolute;inset:auto .75rem 0;border-bottom:3px solid currentColor}
.roster-steps button:focus-visible,.roster-section legend:focus-visible{outline:2px solid var(--aw-accent,#245e49);outline-offset:2px}
@media(max-width:640px){.roster-steps{padding:.5rem}.roster-editor .roster-steps button{padding:.65rem .75rem}}
.roster-toolbar { display:flex; flex-wrap:wrap; align-items:center; gap:16px; margin-block:16px; }
.roster-detail { display:block; color:var(--aw-muted,#657068); }
.roster-editor { margin-block:0; border:1px solid var(--aw-line,#dce3dd);border-radius:16px;background:var(--aw-surface,#fff);overflow:clip; }
.roster-editor-head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;padding:1.5rem;border-bottom:1px solid var(--aw-line,#dce3dd)}
.roster-editor-head h2{font-size:1.35rem;margin:0 0 .4rem;letter-spacing:-.025em}.roster-editor-head p{margin:0;color:var(--aw-muted,#657068);font-size:.85rem}.roster-editor-head .roster-kicker{font-size:.7rem;text-transform:uppercase;letter-spacing:.1em;margin-bottom:.5rem}.roster-editor-head h2:focus-visible{outline:2px solid var(--aw-accent,#245e49);outline-offset:4px}
.roster-editor .roster-section{border:0;border-bottom:1px solid var(--aw-line,#dce3dd);border-radius:0;margin:0;padding:1.5rem;min-width:0}.roster-section legend{float:left;width:100%;margin:0 0 .6rem;padding:0;font-size:1rem;font-weight:650;display:flex;gap:.65rem;align-items:center}.roster-section legend+*{clear:both}.roster-section legend span{font-variant-numeric:tabular-nums;font-size:.7rem;color:var(--aw-muted,#657068);border:1px solid var(--aw-line,#dce3dd);border-radius:6px;padding:.2rem .35rem}
.roster-editor .roster-section-help{color:var(--aw-muted,#657068);font-size:.85rem;margin:0 0 1.2rem}.roster-editor .roster-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.25rem;margin-block:1rem}.roster-editor label{display:grid;gap:.4rem;font-size:.85rem;font-weight:550;margin:0}.roster-editor :is(input:not([type=checkbox]),select,textarea){box-sizing:border-box;width:100%;min-width:0;font-size:1rem;line-height:1.45;padding:.65rem .8rem;border-radius:8px;min-height:44px;margin:0}.roster-editor textarea{resize:vertical;min-height:6rem}.roster-editor .roster-hint{font-size:.8rem;font-weight:400;line-height:1.5;color:var(--aw-muted,#657068);margin:.45rem 0 0}.roster-editor :is(input,select,textarea):user-invalid{border-color:#b34737}.roster-context{display:grid;grid-template-columns:1fr 1fr;gap:1rem;background:var(--aw-sunken,#f5f7f4);padding:1rem;border-radius:8px}.roster-context div{display:grid;gap:.3rem;overflow-wrap:anywhere}.roster-context span,.roster-context small{font-size:.8rem;color:var(--aw-muted,#657068)}.roster-context strong{font-size:.9rem}.roster-optional,.roster-guardian{margin-top:1rem;padding:1rem;background:var(--aw-sunken,#f5f7f4);border-radius:8px}.roster-editor .roster-check{display:flex;gap:.65rem;align-items:center}.roster-check input{width:1.1rem;height:1.1rem;flex:none}.roster-editor-actions{display:flex;align-items:center;gap:.75rem;padding:1rem 1.5rem;position:sticky;bottom:0;background:var(--aw-surface,#fff);border-top:1px solid var(--aw-line,#dce3dd)}.roster-editor-actions p{font-size:.8rem;color:var(--aw-muted,#657068);margin:0 auto 0 0;max-width:28rem}.roster-editor button{min-height:44px}.roster-editor .roster-save{background:var(--aw-accent,#245e49);color:white;border-color:var(--aw-accent,#245e49)}.roster-errors{margin:1rem 1.5rem;padding:1rem;border-left:3px solid #b34737;background:#fff5f2}.roster-errors p{margin:.4rem 0}
@media(min-width:1100px){.roster-editor .roster-section{padding-inline:2rem}.roster-editor-head{padding-inline:2rem}}
@media(max-width:640px){.roster-editor .roster-fields,.roster-context{grid-template-columns:1fr;gap:1rem}.roster-editor-head,.roster-editor .roster-section{padding:1rem}.roster-editor-actions{flex-wrap:wrap;padding:1rem}.roster-editor-actions p{flex-basis:100%;max-width:none}.roster-editor-actions button{flex:1}.roster-close{white-space:nowrap}}

</style>
