<script setup lang="ts">
import { computed, ref } from 'vue';
import { useFetch } from '#imports';
import { useCoursesMutation } from '../../utils/courses-ui';
import { freshCoursesData } from '../../utils/courses-fetch';
const props=defineProps<{offeringId:string;enrollmentId:string;revision:string;source:string}>();
const endpoint=`/api/admin/courses/offerings/${encodeURIComponent(props.offeringId)}/enrollments/${encodeURIComponent(props.enrollmentId)}/payment-link`;
type Link={id:string;token:string;title:string;amountMinor:number;expiresAt:string;state:string;fulfilled:boolean;publicBaseUrl?:string};
const {data:link,error,pending,refresh}=await useFetch<Link|null>(endpoint,{getCachedData:freshCoursesData});
const {request,run,busy,errors}=useCoursesMutation(),days=ref(7),copied=ref(false),copyError=ref('');
const labels:Record<string,string>={open:'În așteptarea plății',expired:'Expirat',starting:'Plată în curs de inițiere',unknown:'Necesită verificare', 'requires-action':'Așteaptă plata în NETOPIA',paid:'Plătit',review:'Necesită verificare'};
const amount=computed(()=>link.value?new Intl.NumberFormat('ro-RO',{style:'currency',currency:'RON'}).format(link.value.amountMinor/100):'');
const url=computed(()=>link.value?`${link.value.publicBaseUrl||(typeof window!=='undefined'?window.location.origin:'')}/plata/inscriere/${link.value.id}#token=${encodeURIComponent(link.value.token)}`:'');
async function generate(){const result=await run(()=>request<Link>(endpoint,{method:'POST',body:{_rev:props.revision,days:days.value}}));if(result){link.value=result;copied.value=false;}}
async function copy(){try{await navigator.clipboard.writeText(url.value);copied.value=true;copyError.value='';}catch{copyError.value='Selectează și copiază adresa de mai jos.';}}
</script>
<template>
 <section class="payment-link" aria-label="Plată online">
  <h3>Plată online</h3><p>Trimite un link pentru această rezervare. Suma este preluată din produsul asociat ediției.</p>
  <p v-if="pending" role="status">Se verifică linkul…</p>
  <p v-if="error" role="alert">Linkul nu poate fi încărcat. <button type="button" @click="refresh()">Reîncearcă</button></p>
  <p v-for="(message,key) in errors" :key="key" role="alert">{{message}}</p>
  <template v-if="link">
   <p><strong>{{amount}}</strong> · {{labels[link.state]||link.state}} <span v-if="link.fulfilled">· Înscriere confirmată</span></p>
   <p>Valabil pentru inițiere până la {{new Date(link.expiresAt).toLocaleString('ro-RO')}}. O plată pornită poate fi confirmată ulterior.</p>
   <label>Link pentru aplicant<input :value="url" readonly aria-label="Link de plată pentru aplicant" @focus="($event.target as HTMLInputElement).select()" /></label>
   <div class="payment-link-actions"><button type="button" @click="copy">{{copied?'Link copiat':'Copiază linkul'}}</button><button type="button" :disabled="pending" @click="refresh()">Actualizează starea</button></div><p v-if="copied" role="status">Linkul este pregătit pentru trimitere.</p><p v-if="copyError" role="alert">{{copyError}}</p>
  </template>
  <div v-if="!error&&!pending&&(!link||['expired','open'].includes(link.state))&&source!=='payment'" class="payment-link-actions">
   <label>Valabilitate<select v-model.number="days"><option :value="1">1 zi</option><option :value="7">7 zile</option><option :value="14">14 zile</option><option :value="30">30 de zile</option></select></label><button type="button" :disabled="busy" @click="generate">{{busy?'Se generează…':link?'Actualizează linkul':'Generează link de plată'}}</button>
  </div>
  <p class="payment-link-note">La pornirea plății, plata este urmărită separat de înscriere. Locul existent nu este duplicat. Expirarea linkului nu anulează rezervarea; înscrierile deja active își păstrează accesul.</p>
 </section>
</template>
<style scoped>
.payment-link{margin-top:1.5rem;padding:1.25rem;border:1px solid var(--aw-line,#dce3dd);border-radius:10px;background:var(--aw-sunken,#f5f7f4)}.payment-link h3{margin:0;font-size:1rem}.payment-link p{font-size:.85rem;line-height:1.5}.payment-link-actions{display:flex;gap:.75rem;align-items:end;flex-wrap:wrap;margin-top:1rem}.payment-link label{display:grid;gap:.4rem;font-size:.85rem}.payment-link input{width:100%;min-width:0}.payment-link-note{color:var(--aw-muted,#657068)}.payment-link button{min-height:44px}
</style>
