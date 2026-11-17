<script setup lang="ts">
import CoursesRichText from "./CoursesRichText.vue";
import { freshCoursesData } from "../../utils/courses-fetch";
import { ref, watch, onMounted, computed, reactive, useId } from "vue";
import { useFetch, useCookie, navigateTo } from "#imports";
import type {
  PublicCourse,
  PublicOffering,
  CourseEnrollment,
} from "../../../utils/types";
import { coursesDate, useCoursesMutation } from "../../utils/courses-ui";
import CoursesSurface from "./CoursesSurface.vue";
import { COURSES_JOIN_DRAFT_KEY, readCoursesJoinDraft, storeCoursesJoinDraft } from '../../utils/courses-join-draft';
const props = defineProps<{ slug: string; paidCheckout?: boolean }>();
const emit = defineEmits<{ enrolled: [enrollment: CourseEnrollment] }>();
const { data, pending, error, refresh } = await useFetch<{
  course: PublicCourse;
  offerings: PublicOffering[];
}>(() => `/api/courses/v1/catalog/${encodeURIComponent(props.slug)}`, {
  getCachedData: freshCoursesData,
});
const attendeeName = ref("");
const participation=ref<'self'|'gift'>('self');
const attendeeEmail=ref(''),giftMessage=ref('');
const guests=ref<Array<{attendeeName:string;attendeeEmail:string;guardianConfirmed:boolean}>>([]);
const bookingId=ref('');
let lastPayload='';
const redirectTo=useCookie<string | null>('redirectTo',{sameSite:'lax',path:'/'});
const restoredDraft=ref(false);
onMounted(()=>{
 try {const raw=sessionStorage.getItem(COURSES_JOIN_DRAFT_KEY);const draft=readCoursesJoinDraft(raw,props.slug);if(draft){offeringId.value=draft.offeringId;attendeeName.value=draft.attendeeName;participation.value=draft.participation;attendeeEmail.value=draft.attendeeEmail;giftMessage.value=draft.giftMessage;guardianConfirmed.value=draft.guardianConfirmed;guests.value=draft.guests;bookingId.value=draft.bookingId;lastPayload=JSON.stringify({offeringId:draft.offeringId,attendees:[{attendeeName:draft.attendeeName,guardianConfirmed:draft.guardianConfirmed,participation:draft.participation,attendeeEmail:draft.attendeeEmail,giftMessage:draft.giftMessage},...draft.guests.map(g=>({...g,participation:'guest'}))]});restoredDraft.value=true;}else if(raw)sessionStorage.removeItem(COURSES_JOIN_DRAFT_KEY);}catch{}
});
function discardDraft(){try{sessionStorage.removeItem(COURSES_JOIN_DRAFT_KEY);}catch{}restoredDraft.value=false;offeringId.value='';attendeeName.value='';attendeeEmail.value='';giftMessage.value='';guests.value=[];guardianConfirmed.value=false;participation.value='self';bookingId.value='';}
async function signIn(){
 try{storeCoursesJoinDraft(sessionStorage,{slug:props.slug,offeringId:offeringId.value,attendeeName:attendeeName.value,participation:participation.value,attendeeEmail:attendeeEmail.value,giftMessage:giftMessage.value,guardianConfirmed:guardianConfirmed.value,bookingId:bookingId.value,guests:guests.value});}
 catch{errors.value={form:'Browserul nu permite păstrarea formularului. Activează stocarea pentru acest site înainte de autentificare.'};return;}
 redirectTo.value=`/curs/${encodeURIComponent(props.slug)}`;
 await navigateTo('/login');
}
const guardianConfirmed = ref(false);
const offeringId = ref("");
const { request, busy, errors, summary, notice, run } = useCoursesMutation();
watch(
  () => props.slug,
  () => {
    offeringId.value = "";
    attendeeName.value = "";
    guardianConfirmed.value = false;
    guests.value=[];participation.value='self';attendeeEmail.value='';giftMessage.value='';bookingId.value='';
    errors.value = {};
    try{sessionStorage.removeItem(COURSES_JOIN_DRAFT_KEY);}catch{}restoredDraft.value=false;
    notice.value = "";
  },
);
const paid=computed(()=>Boolean(props.paidCheckout&&data.value?.offerings.find(o=>o.id===offeringId.value)?.productId));
const quote=ref<{unitAmountMinor:number;available:boolean}|null>(null),quoteError=ref('');
const billing=reactive({firstName:'',lastName:'',email:'',phone:'',city:'',state:'',postalCode:'',details:''});
const billingId=useId();
const billingFields=[{key:'firstName',label:'Prenume',autocomplete:'given-name',type:'text'},{key:'lastName',label:'Nume',autocomplete:'family-name',type:'text'},{key:'email',label:'Email cumpărător',autocomplete:'email',type:'email'},{key:'phone',label:'Telefon',autocomplete:'tel',type:'tel'},{key:'city',label:'Localitate',autocomplete:'address-level2',type:'text'},{key:'state',label:'Județ / sector',autocomplete:'address-level1',type:'text'},{key:'postalCode',label:'Cod poștal',autocomplete:'postal-code',type:'text'},{key:'details',label:'Adresă',autocomplete:'street-address',type:'text'}] as const;
const totalLabel=computed(()=>quote.value?new Intl.NumberFormat('ro-RO',{style:'currency',currency:'RON'}).format(quote.value.unitAmountMinor*(guests.value.length+1)/100):'');
let quoteSequence=0;
watch([offeringId,paid],async()=>{
 const seq=++quoteSequence;quote.value=null;quoteError.value='';if(!paid.value)return;
 try{const result=await request<{unitAmountMinor:number;available:boolean}>(`/api/courses/v1/offerings/${encodeURIComponent(offeringId.value)}/quote`);if(seq===quoteSequence)quote.value=result;}
 catch{if(seq===quoteSequence)quoteError.value='Oferta nu este disponibilă momentan. Alege din nou ediția pentru a reîncerca.';}
});
async function enroll() {
  const attendees=[{attendeeName:attendeeName.value,guardianConfirmed:guardianConfirmed.value,participation:participation.value,attendeeEmail:attendeeEmail.value,giftMessage:giftMessage.value},...guests.value.map(g=>({...g,participation:'guest'}))];
  const fingerprint=JSON.stringify({offeringId:offeringId.value,attendees,...(paid.value?{billing}: {})});
  if(!bookingId.value||lastPayload!==fingerprint){bookingId.value=crypto.randomUUID();lastPayload=fingerprint;}
  if(paid.value){
    if(!quote.value?.available){errors.value={form:'Plata online nu este încă disponibilă.'};return;}
    const result=await run(async()=>{
      try{return await request<{id:string}>(`/api/courses/v1/offerings/${encodeURIComponent(offeringId.value)}/checkout`,{method:'POST',body:{attendees,bookingId:bookingId.value,billing,expectedAmountMinor:quote.value!.unitAmountMinor*attendees.length}});}
      catch(error:any){if((error.statusCode??error.status)===401){await signIn();return;}throw error;}
    });
    if(result){try{sessionStorage.removeItem(COURSES_JOIN_DRAFT_KEY);}catch{}await navigateTo(`/cont/plata/${result.id}`);}
    return;
  }
  const result = await run(async () => {
    try { return await request<{ enrollment: CourseEnrollment; enrollments?: CourseEnrollment[] }>(
      `/api/courses/v1/offerings/${encodeURIComponent(offeringId.value)}/enrollments`,
      {
        method: "POST",
        body: {
          attendees, bookingId:bookingId.value,
        },
      },
    ); } catch(error:any) { if((error.statusCode??error.status)===401){await signIn();return;}throw error; }
  });
  if (result) {
    try{sessionStorage.removeItem(COURSES_JOIN_DRAFT_KEY);}catch{}restoredDraft.value=false;
    notice.value =
      result.enrollment.status === "active"
        ? `Înscrierea este activă pentru ${result.enrollments?.length ?? 1} participanți. Veți găsi materialele în Cursurile mele.`
        : `Solicitarea pentru ${result.enrollments?.length ?? 1} participanți a fost trimisă. Un administrator trebuie să confirme înscrierea înainte de a primi acces.`;
    emit("enrolled", result.enrollment);
    await refresh();
  }
}
</script>
<template>
  <CoursesSurface :title="data?.course.title || 'Detalii curs'">
    <p v-if="pending" role="status">Se încarcă…</p>
    <div v-else-if="error" role="alert">
      Cursul nu este disponibil.
      <button type="button" @click="refresh()">Reîncearcă</button>
    </div>
    <template v-else-if="data"
      ><p class="muted">
        {{ data.course.category }} ·
        {{
          data.course.audience === "children" ? "Pentru copii" : "Pentru adulți"
        }}
      </p>
      <CoursesRichText :value="data.course.summary" />
      <CoursesRichText :value="data.course.description" />
      <section v-if="data.course.instructors.length">
        <h2>Lectori</h2>
        <article
          v-for="instructor in data.course.instructors"
          :key="instructor.id"
        >
          <h3>{{ instructor.name }}</h3>
          <CoursesRichText :value="instructor.biography" />
        </article>
      </section>
      <section v-if="data.course.lessons.length">
        <h2>Ce vom explora</h2>
        <ol>
          <li v-for="lesson in data.course.lessons" :key="lesson.id">
            {{ lesson.title }}
          </li>
        </ol>
      </section>
      <h2>Ediții și înscriere</h2>
      <p v-if="!data.offerings.length">Nu sunt ediții disponibile momentan.</p>
      <p v-if="restoredDraft" role="status">Am restaurat înscrierea. Verifică ediția și participanții, apoi confirmă trimiterea. <button type="button" @click="discardDraft">Renunță la formularul salvat</button></p>
      <form
        v-if="data.offerings.length"
        method="post"
        :action="`/api/courses/v1/offerings/${offeringId}/enrollments`"
        aria-label="Solicită înscrierea"
        @submit.prevent="enroll"
      >
        <div
          v-if="Object.keys(errors).length"
          ref="summary"
          role="alert"
          tabindex="-1"
        >
          <strong>Verificați înscrierea</strong>
          <ul>
            <li v-for="(message, field) in errors" :key="field">
              {{ message }}
            </li>
          </ul>
        </div>
        <fieldset :disabled="busy">
          <legend>Alege ediția</legend>
          <label
            v-for="offering in data.offerings"
            :key="offering.id"
            class="card"
            ><span
              ><input
                v-model="offeringId"
                type="radio"
                name="offeringId"
                :value="offering.id"
                :disabled="
                  offering.status !== 'open' || offering.availableSeats < 1
                "
                required
              />
              {{ offering.title }}</span
            ><span
              >{{ offering.mode === "online" ? "Online" : "În sală" }} ·
              {{ offering.availableSeats }} locuri disponibile</span
            ><span v-for="session in offering.sessions" :key="session.id"
              >{{ session.title }} ·
              {{ coursesDate(session.startsAt, offering.timezone) }} ({{
                offering.timezone
              }})<span v-if="session.location">
                · {{ session.location }}</span
              ></span
            ><small v-if="offering.registrationClosesAt"
              >Înscrieri până la
              {{
                coursesDate(offering.registrationClosesAt, offering.timezone)
              }}</small
            ><small
              v-if="
                !(paidCheckout && offering.productId) && (offering.registrationMode === 'request' ||
                data.course.audience === 'children')
              "
              >Înscrierea necesită confirmarea unui administrator. Această
              solicitare nu reprezintă o plată.</small
            ></label
          >
        </fieldset>
        <label>Înscriere<select v-model="participation" name="participation"><option value="self">Particip eu</option><option value="gift">Ofer un cadou</option></select></label>
        <label
          >Numele participantului<input
            v-model="attendeeName"
            name="attendeeName"
            autocomplete="name"
            required
            maxlength="200"
            :aria-invalid="Boolean(errors.attendeeName)"
        /></label>
        <label v-if="data.course.audience === 'children'" class="check"
          ><input
            v-model="guardianConfirmed"
            name="guardianConfirmed"
            type="checkbox"
            required
            :aria-invalid="Boolean(errors.guardianConfirmed)"
          />Confirm că sunt părintele sau reprezentantul legal al
          participantului.</label
        >
        <label>Email participant {{participation==='gift'?'(destinatar cadou)':'(opțional)'}}<input v-model="attendeeEmail" name="attendeeEmail" type="email" :required="participation==='gift'" maxlength="254" /></label>
        <label v-if="participation==='gift'">Mesaj pentru destinatar<textarea v-model="giftMessage" name="giftMessage" maxlength="1000" /></label>
        <p v-if="participation==='gift'" class="muted">Destinatarul primește mesajul cadou după confirmarea locului. Vei gestiona înscrierea din contul tău. Destinatarul poate activa accesul propriu folosind invitația.</p>
        <fieldset v-for="(guest,index) in guests" :key="index"><legend>Invitat {{index+1}}</legend>
          <label>Nume<input v-model="guest.attendeeName" :name="`guests.${index}.attendeeName`" required maxlength="200" /></label>
          <label>Email (opțional)<input v-model="guest.attendeeEmail" :name="`guests.${index}.attendeeEmail`" type="email" maxlength="254" /></label>
          <label v-if="data.course.audience==='children'"><input v-model="guest.guardianConfirmed" type="checkbox" required /> Sunt reprezentantul legal al acestui participant.</label>
          <button type="button" :disabled="busy" @click="guests.splice(index,1)">Elimină invitatul</button>
        </fieldset>
        <button type="button" :disabled="busy || guests.length>=4" @click="guests.push({attendeeName:'',attendeeEmail:'',guardianConfirmed:false})">Adaugă un invitat</button>
        <p>{{guests.length+1}} participanți · fiecare persoană ocupă un loc după confirmare.</p>
        <fieldset v-if="paid" :disabled="busy" class="course-billing">
          <legend>Date de facturare · România</legend>
          <p>Toate câmpurile sunt obligatorii. Datele cardului se introduc doar pe pagina securizată NETOPIA.</p>
          <div v-for="field in billingFields" :key="field.key">
            <label :for="`${billingId}-${field.key}`">{{field.label}}</label>
            <input :id="`${billingId}-${field.key}`" v-model="billing[field.key]" :name="`billing.${field.key}`" :type="field.type" :autocomplete="`billing ${field.autocomplete}`" required maxlength="254" />
          </div>
          <p v-if="quoteError" role="alert">{{quoteError}}</p>
          <p v-else-if="quote" role="status">Total: <strong>{{totalLabel}}</strong> · {{guests.length+1}} participanți. <span v-if="!quote.available">Plata online nu este încă disponibilă.</span></p>
          <p v-else role="status">Se încarcă prețul…</p>
        </fieldset>
        <slot name="enrollment-help"
          ><p class="muted">
            Este necesar un cont autentificat. Dacă trebuie să te autentifici, păstrăm formularul în această filă timp de 30 de minute; trimiterea necesită confirmarea ta.
          </p></slot
        ><button type="submit" :disabled="busy || !offeringId">
          {{ busy ? "Se trimite…" : paid ? `Continuă spre plată · ${totalLabel}` : "Trimite înscrierea" }}
        </button>
      </form>
      <p v-if="notice" role="status">{{ notice }}</p>
    </template>
  </CoursesSurface>
</template>

<style scoped>
.course-billing { max-inline-size: 40rem; }
.course-billing input { min-block-size: 3rem; font-size: max(1rem, 1em); }
.course-billing input:user-invalid { border-color: #a83124; }
.course-billing input:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }

.course-image {
  width: 100%;
  max-height: 440px;
  object-fit: cover;
  border-radius: 6px;
  margin-bottom: 1.5rem;
}
</style>
