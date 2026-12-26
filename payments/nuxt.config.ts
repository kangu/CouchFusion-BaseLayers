import { fileURLToPath } from 'node:url';
export default defineNuxtConfig({
 modules:[fileURLToPath(new URL('../database/register-http.ts',import.meta.url))],
 alias:{'#payments':fileURLToPath(new URL('.',import.meta.url))},
 runtimeConfig:{payments:{enabled:false,defaultProvider:'netopia',publicBaseUrl:'',netopia:{environment:'sandbox',apiKey:'',posSignature:'',notificationPublicKey:''}}},
});
