<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { navigateTo, useCookie, useHead } from '#imports';
import CoursesSurface from './CoursesSurface.vue';
import { useCoursesMutation } from '../../utils/courses-ui';
const { request,run,busy,errors,summary }=useCoursesMutation();
const token=ref(''),ready=ref(false),signInRequired=ref(false);
const key='courses:claim:v1';
const redirectTo=useCookie<string|null>('redirectTo',{sameSite:'lax',path:'/'});
useHead({meta:[{name:'referrer',content:'no-referrer'},{name:'robots',content:'noindex, nofollow'}]});
onMounted(()=>{
 try {
  const fragment=new URLSearchParams(location.hash.slice(1)).get('token');
  if(fragment){history.replaceState(history.state,'',location.pathname);if(fragment.length<=1500){token.value=fragment;sessionStorage.setItem(key,JSON.stringify({token:fragment,expiresAt:Date.now()+30*60*1000}));}}
  else {const saved=JSON.parse(sessionStorage.getItem(key)||'null');if(saved?.expiresAt>Date.now()&&typeof saved.token==='string'&&saved.token.length<=1500)token.value=saved.token;else sessionStorage.removeItem(key);}
 } catch {errors.value={form:'Nu putem păstra invitația în această filă. Permite stocarea pentru acest site și redeschide linkul.'};}
 ready.value=true;
});
async function claim(){
 const result=await run(async()=>{try{return await request('/api/courses/v1/invitations/claim',{method:'POST',body:{token:token.value}});}catch(error:any){const status=error.statusCode??error.status;if(status===401){signInRequired.value=true;return;}if(status===410)throw {data:{errors:{form:'Invitația nu mai este valabilă sau a expirat. Cere organizatorului o invitație nouă.'}}};if(status===409)throw {data:{errors:{form:String(error?.data?.statusMessage||'').includes('organizer')?'Folosește contul participantului, nu contul organizatorului.':'Invitația a fost deja acceptată de un alt cont. Contactează organizatorul.'}}};throw error;}});
 if(result){try{sessionStorage.removeItem(key);}catch{}token.value='';await navigateTo('/cont/cursuri');}
}
async function login(){try{const saved=JSON.parse(sessionStorage.getItem(key)||'null');if(saved?.token!==token.value||saved.expiresAt<=Date.now())throw new Error();}catch{errors.value={form:'Invitația nu a putut fi păstrată. Permite stocarea pentru acest site și redeschide linkul.'};return;}redirectTo.value='/cont/invitatie';await navigateTo('/login');}
</script>
<template>
 <CoursesSurface title="Invitație la curs">
  <p>Activează participarea în contul tău pentru a vedea materialele și întâlnirile. Organizatorul păstrează gestionarea înscrierii.</p>
  <p>Linkul este personal și expiră după 7 zile. Folosește contul participantului, nu contul persoanei care a făcut înscrierea.</p>
  <div v-if="Object.keys(errors).length" ref="summary" role="alert" tabindex="-1"><p v-for="(message,field) in errors" :key="field">{{message}}</p></div>
  <template v-if="ready && token">
   <p v-if="signInRequired">Autentifică-te, apoi revino aici pentru a confirma invitația.</p>
   <button v-if="signInRequired" type="button" @click="login">Autentifică-te și continuă</button>
   <button v-else type="button" :disabled="busy" @click="claim">{{busy?'Se verifică…':'Acceptă invitația în contul meu'}}</button>
  </template>
  <p v-else-if="ready">Deschide linkul complet primit de la organizator. Dacă a expirat, solicită o invitație nouă.</p>
 </CoursesSurface>
</template>
