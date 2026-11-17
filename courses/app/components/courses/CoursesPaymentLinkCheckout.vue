<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, reactive, ref, useId } from 'vue';
import { useRequestFetch } from '#imports';
import CoursesSurface from './CoursesSurface.vue';
const props=defineProps<{id:string}>(),request=useRequestFetch(),fieldId=useId();
const token=ref(''),loading=ref(true),busy=ref(false),error=ref('');
type Link={title:string;state:string;amountMinor:number;expiresAt:string;hostedUrl?:string;fulfilled:boolean};
const data=ref<Link|null>(null);
const billing=reactive({firstName:'',lastName:'',email:'',phone:'',city:'',state:'',postalCode:'',details:''});
const fields=[['firstName','Prenume','given-name'],['lastName','Nume','family-name'],['email','Email','email'],['phone','Telefon','tel'],['city','Localitate','address-level2'],['state','Județ / sector','address-level1'],['postalCode','Cod poștal','postal-code'],['details','Adresă','street-address']] as const;
const amount=computed(()=>data.value?new Intl.NumberFormat('ro-RO',{style:'currency',currency:'RON'}).format(data.value.amountMinor/100):'');
const endpoint=`/api/courses/v1/payment-links/${encodeURIComponent(props.id)}`;
let timer:ReturnType<typeof setTimeout>|undefined,polls=0;
const headers=()=>({authorization:`Bearer ${token.value}`});
function message(e:any){return e?.data?.statusMessage||'Operațiunea nu a reușit. Reîncearcă sau contactează organizatorul.';}
async function refresh(){if(!token.value)return;loading.value=true;error.value='';try{data.value=await request<Link>(endpoint,{headers:headers()});}catch(e){error.value=message(e);}finally{loading.value=false;}}
async function pay(){if(busy.value)return;busy.value=true;error.value='';try{const result=await request<{hostedUrl?:string}>(`${endpoint}/pay`,{method:'POST',headers:headers(),body:{billing}});if(result.hostedUrl){window.location.assign(result.hostedUrl);return;}await refresh();}catch(e){error.value=message(e);}finally{busy.value=false;}}
function poll(){timer=setTimeout(async()=>{if(data.value?.fulfilled||['review','expired','open'].includes(data.value?.state??'')||polls++>=24)return;await refresh();poll();},5000);}
onMounted(async()=>{
 const key=`course-payment-link:${props.id}`;
 token.value=new URLSearchParams(window.location.hash.slice(1)).get('token')||'';
 try{if(token.value)sessionStorage.setItem(key,token.value);else token.value=sessionStorage.getItem(key)||'';}catch{/* The original link still works without storage. */}
 if(!token.value){error.value='Deschide linkul complet primit de la organizator pentru a vedea plata.';loading.value=false;return;}
 await refresh();poll();
});
onBeforeUnmount(()=>clearTimeout(timer));
</script>
<template>
 <CoursesSurface title="Plata înscrierii">
  <div class="link-checkout">
   <p v-if="loading&&!data" role="status">Se verifică linkul…</p><p v-if="error" role="alert" class="link-error">{{error}}</p>
   <template v-if="data">
    <header><p class="link-eyebrow">Casa Paleologu · Înscriere</p><h2>{{data.title}}</h2><strong class="link-amount">{{amount}}</strong></header>
    <p v-if="data.fulfilled" role="status">Plata este confirmată, iar înscrierea este activă.</p>
    <p v-else-if="data.state==='paid'" role="status">Plata este confirmată. Se actualizează înscrierea; verifică din nou în câteva momente.</p>
    <p v-else-if="data.state==='expired'">Linkul a expirat. Cere un link nou organizatorului.</p>
    <p v-else-if="data.state==='review'||data.state==='unknown'">Plata necesită verificare. Contactează organizatorul înainte de a încerca o altă plată.</p>
    <template v-else-if="data.hostedUrl"><p>Plata a fost inițiată. Continuă pe pagina securizată NETOPIA.</p><a class="link-primary" :href="data.hostedUrl" rel="noreferrer">Continuă plata · {{amount}}</a></template>
    <form v-else-if="data.state==='open'||data.state==='starting'" aria-label="Date pentru plata înscrierii" @submit.prevent="pay">
     <fieldset :disabled="busy"><legend>Date de facturare</legend><p>Completează datele persoanei care plătește. Facturarea este disponibilă pentru persoane fizice din România.</p>
      <div class="link-fields"><label v-for="[key,label,autocomplete] in fields" :key="key" :for="`${fieldId}-${key}`">{{label}} *<input :id="`${fieldId}-${key}`" v-model="billing[key]" :name="key" :autocomplete="`billing ${autocomplete}`" :type="key==='email'?'email':key==='phone'?'tel':'text'" required maxlength="254" /></label></div>
     </fieldset><p>Vei introduce datele cardului pe pagina securizată NETOPIA.</p><button class="link-primary" type="submit" :disabled="busy">{{busy?'Se pregătește plata…':`Plătește ${amount}`}}</button>
    </form>
    <button v-if="!data.fulfilled" type="button" class="link-refresh" :disabled="loading||busy" @click="refresh">Actualizează starea</button>
   </template>
   <button v-else-if="token&&!loading" type="button" @click="refresh">Reîncearcă</button>
  </div>
 </CoursesSurface>
</template>
<style scoped>
.link-checkout{max-width:46rem;margin-inline:auto}.link-checkout header{border-bottom:1px solid #dce3dd;padding-bottom:1.5rem;margin-bottom:1.5rem}.link-eyebrow{font-size:.8rem;color:#657068}.link-checkout h2{font-size:1.5rem;line-height:1.3}.link-amount{font-size:1.75rem}.link-checkout fieldset{border:0;padding:0;margin:0}.link-checkout legend{font-size:1.1rem;font-weight:650}.link-fields{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.link-fields label{display:grid;gap:.4rem;font-size:.9rem}.link-fields input{width:100%;box-sizing:border-box;min-height:48px;font:inherit;font-size:1rem;padding:.7rem;border:1px solid #88938d;border-radius:8px}.link-primary{display:inline-block;background:#245e49;color:white;padding:.85rem 1.2rem;border:0;border-radius:8px;min-height:48px;font:inherit;text-decoration:none}.link-refresh{display:block;margin-top:1.25rem;min-height:48px}.link-error{padding:1rem;border-left:3px solid #a83124;background:#fff4f0}.link-checkout :focus-visible{outline:2px solid #245e49;outline-offset:3px}.link-checkout input:user-invalid{border-color:#a83124}@media(max-width:600px){.link-fields{grid-template-columns:1fr}}
</style>
