<script setup lang="ts">
import { computed, useId } from 'vue';
import { coursesPageNumbers } from '../../utils/courses-pagination';
const props=defineProps<{page:number;pages:number;limit:number;pending:boolean}>();
const emit=defineEmits<{'update:limit':[number];go:[number]}>();
const limitLabelId = useId();
const numbers=computed(()=>coursesPageNumbers(props.page,props.pages));
</script>
<template><nav class="list-pager" aria-label="Paginare"><div class="list-pager-size"><span :id="limitLabelId">Pe pagină</span><select :aria-labelledby="limitLabelId" name="limit" :value="limit" @change="emit('update:limit',Number(($event.target as HTMLSelectElement).value))"><option :value="10">10</option><option :value="20">20</option><option :value="50">50</option></select></div><button type="button" aria-label="Prima pagină" :disabled="pending||page<=1" @click="emit('go',1)">«</button><button type="button" aria-label="Pagina anterioară" :disabled="pending||page<=1" @click="emit('go',page-1)">Anterior</button><template v-for="(number,index) in numbers" :key="index"><span v-if="number===null">…</span><button v-else type="button" :aria-label="`Pagina ${number}`" :aria-current="number===page?'page':undefined" :disabled="pending||number===page" @click="emit('go',number)">{{number}}</button></template><button type="button" aria-label="Pagina următoare" :disabled="pending||page>=pages" @click="emit('go',page+1)">Următor</button><button type="button" aria-label="Ultima pagină" :disabled="pending||page>=pages" @click="emit('go',pages)">»</button></nav></template>
<style scoped>
.list-pager,
.list-pager-size {
  display: flex;
  align-items: center;
  gap: .5rem;
  margin: 0;
}
.list-pager { flex-wrap: wrap; }
.list-pager-size { flex: 0 0 auto; white-space: nowrap; }
.list-pager .list-pager-size select { width: auto; }
.list-pager select,
.list-pager button { box-sizing: border-box; height: 44px; }
.list-pager [aria-current=page] {
  background: var(--aw-accent, #245e49);
  color: white;
  opacity: 1;
}
</style>
