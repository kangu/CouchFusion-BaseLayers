import { useRuntimeConfig } from '#database/http';
import { createNetopiaProvider, netopiaReadiness, type NetopiaConfig } from './payments-netopia';
import { createPaymentsRepository } from './payments-repository';
import { createPaymentsService } from './payments-service';
import { PaymentsError, type PaymentDocument } from './payments-model';
let instance:ReturnType<typeof createPaymentsService>|undefined;
let consumer:((d:PaymentDocument)=>Promise<void>)|undefined;
export function registerPaymentsConsumer(fn:typeof consumer){consumer=fn;}
export function paymentsStorageOptions(){const c=useRuntimeConfig();return {baseUrl:String(c.couchUrl||process.env.COUCHDB_URL||'http://localhost:5984'),prefix:String(c.dbLoginPrefix),adminAuth:c.couchAdminAuth as string|undefined};}
export function paymentsConfiguration(){const c=useRuntimeConfig().payments;return {...c.netopia,publicBaseUrl:c.publicBaseUrl} as NetopiaConfig;}
export function paymentsReadiness(){const c=useRuntimeConfig().payments;const check=netopiaReadiness(paymentsConfiguration());if(c.defaultProvider!=='netopia'){check.ready=false;check.missing.push('supported default provider');}return {...check,enabled:String(c.enabled)==='true',provider:'netopia',environment:'sandbox'};}
export function assertPaymentsEnabled(){const r=paymentsReadiness();if(!r.enabled||!r.ready)throw new PaymentsError(503,'Plata online nu este încă disponibilă.');}
export function getPaymentsService(){return instance??=createPaymentsService(createPaymentsRepository(paymentsStorageOptions()),createNetopiaProvider(paymentsConfiguration()));}
export async function deliverPaymentsEvents(id?:string){if(!consumer)return;if(id)await getPaymentsService().deliver(id,consumer);else await getPaymentsService().drain(consumer);}
