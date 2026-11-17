import { computed,onMounted,onBeforeUnmount,reactive,ref,shallowRef,watch } from 'vue';
import { useFetch } from '#imports';
import { freshCoursesData } from './courses-fetch';
/** One query watcher owns refresh, storage and pagination for every admin ledger. */
export async function useCoursesList<F extends {search:string;limit:number},T extends {page:number;pages:number}>(options:{endpoint:string;key:string;storageKey:string;defaults:()=>F;restore:(raw:string|null)=>{filters:F;page:number}}){
 const filters=reactive(options.defaults()) as F,page=ref(1),searchInput=ref('');
 let restoring=false,ready=false,timer:ReturnType<typeof setTimeout>|undefined;
 watch(searchInput,value=>{clearTimeout(timer);if(value!==filters.search)timer=setTimeout(()=>{filters.search=value.trim();},250);});
 watch(filters,()=>{if(!restoring)page.value=1;},{flush:'sync'});
 onBeforeUnmount(()=>clearTimeout(timer));
 onMounted(()=>{restoring=true;try{const saved=options.restore(localStorage.getItem(options.storageKey));Object.assign(filters,saved.filters);page.value=saved.page;searchInput.value=filters.search;}catch{}finally{restoring=false;ready=true;}});
 const query=computed(()=>({...filters,page:page.value}));
 const {data:response,pending,error,refresh}=await useFetch<T>(options.endpoint,{key:options.key,query,watch:false,getCachedData:freshCoursesData});
 const data=shallowRef(response.value);watch(response,value=>{if(value)data.value=value;});
 watch(query,()=>{if(ready)try{localStorage.setItem(options.storageKey,JSON.stringify({version:1,filters,page:page.value}));}catch{}void refresh();},{flush:'post'});
 function go(target:number){if(!pending.value&&data.value)page.value=Math.max(1,Math.min(target,data.value.pages));}
 function reset(){clearTimeout(timer);searchInput.value='';Object.assign(filters,options.defaults());page.value=1;}
 return {filters,page,searchInput,query,data,pending,error,refresh,go,reset};
}
