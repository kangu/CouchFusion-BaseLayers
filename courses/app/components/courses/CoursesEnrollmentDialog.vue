<script setup lang="ts">
import { ref,onMounted } from 'vue';
import CoursesEnrollmentEditor from './CoursesEnrollmentEditor.vue';
const props=defineProps<{courseId?:string;offeringId?:string;enrollmentId?:string;bookingId?:string;courses:Array<{id:string;title:string}>}>();
const emit=defineEmits<{close:[];saved:[]}>(),dialog=ref<HTMLDialogElement>(),busy=ref(false),course=ref(props.courseId||'');
onMounted(()=>dialog.value?.showModal());
function close(){if(busy.value)return;dialog.value?.close();}
</script>
<template>
 <dialog ref="dialog" aria-label="Gestionare participant" class="enrollment-dialog" @close="emit('close')" @cancel="busy&&$event.preventDefault()">
  <template v-if="!course"><header><h2>Adaugă participant</h2><button type="button" @click="close">Închide</button></header><label>Alege cursul<select v-model="course" autofocus><option value="" disabled>Selectează cursul</option><option v-for="c in courses" :key="c.id" :value="c.id">{{c.title}}</option></select></label></template>
  <Suspense v-else :key="course"><CoursesEnrollmentEditor :id="course" :offering-id="offeringId" :enrollment-id="enrollmentId" :booking-id="bookingId" @busy="busy=$event" @close="close" @saved="emit('saved')" /><template #fallback><p>Se încarcă formularul…</p><button type="button" @click="close">Închide</button></template></Suspense>
 </dialog>
</template>
<style scoped>
.enrollment-dialog{width:min(860px,calc(100vw - 2rem));max-height:calc(100dvh - 3rem);margin:auto;padding:0;border:1px solid var(--aw-line,#dce3dd);border-radius:16px;background:var(--aw-surface,#fff);color:var(--aw-text,#202b25)}.enrollment-dialog:modal{overscroll-behavior:contain}.enrollment-dialog::backdrop{background:rgb(15 25 20 / .45);overflow:hidden;overscroll-behavior:contain}.enrollment-dialog>header{display:flex;align-items:center;justify-content:space-between;padding:1.5rem}.enrollment-dialog>label{display:grid;gap:.5rem;padding:0 1.5rem 1.5rem}.enrollment-dialog select{min-height:48px;padding:.7rem;font:inherit}.enrollment-dialog :deep(input),.enrollment-dialog :deep(select),.enrollment-dialog :deep(textarea){border:1px solid var(--aw-line,#bbc7be);background:var(--aw-surface,#fff);color:inherit}.enrollment-dialog :deep(button){font:inherit;cursor:pointer;padding:.6rem .9rem;border:1px solid var(--aw-line,#bbc7be);border-radius:8px}.enrollment-dialog :deep(button:disabled){opacity:.55;cursor:default}
</style>
