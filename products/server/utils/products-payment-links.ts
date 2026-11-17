import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { normalizePaymentBilling } from '../../../payments/server/utils/payments-netopia';
import { PaymentsError, type PaymentDocument } from '../../../payments/server/utils/payments-model';
import type { CheckoutAttendee, CheckoutStore, ProductsCheckout } from './products-checkout';
export interface BookingPaymentTarget { offeringId:string;bookingId:string;userId:string;enrollments:Array<{id:string;updatedAt:string;attendee:CheckoutAttendee}>;productId:string;title:string;unitAmountMinor:number }
export interface CoursePaymentLink extends BookingPaymentTarget { _id:string;_rev?:string;type:'products_payment_link';nonce:string;id:string;createdAt:string;createdBy:string;expiresAt:string;state:'open'|'started';checkoutId?:string }
export function coursePaymentLinkId(offeringId:string,enrollmentId:string){return createHash('sha256').update(JSON.stringify(['manual-course-link',offeringId,enrollmentId])).digest('hex');}
export function createProductsPaymentLinks(deps:{store:CheckoutStore;secret:()=>string;target:(offeringId:string,enrollmentId:string,revision?:string)=>Promise<BookingPaymentTarget>;bookingId:(offeringId:string,enrollmentId:string)=>Promise<string>;start:(link:CoursePaymentLink,billing:unknown)=>Promise<{id:string;state:string;hostedUrl?:string}>;payment:(id:string)=>Promise<PaymentDocument|null>;clock?:()=>number}){
 const now=deps.clock??Date.now;
 const signature=(link:CoursePaymentLink)=>{const secret=deps.secret();if(secret.length<32)throw new PaymentsError(503,'Payment link signing is not configured.');return createHmac('sha256',secret).update(JSON.stringify(['course-payment-link-v1',link.id,link.expiresAt,link.nonce])).digest('base64url');};
 async function get(id:string){if(!/^[a-f0-9]{64}$/.test(id))throw new PaymentsError(404,'Link indisponibil.');const d=await deps.store.get<CoursePaymentLink>(`payment-link:${id}`);if(!d||d.type!=='products_payment_link'||!Array.isArray(d.enrollments)||!d.bookingId)throw new PaymentsError(404,'Link indisponibil.');return d;}
 async function authorize(id:string,token:string){const d=await get(id),expected=signature(d);if(!/^[\w-]{43}$/.test(token)||!timingSafeEqual(Buffer.from(token),Buffer.from(expected)))throw new PaymentsError(404,'Link indisponibil.');return d;}
 async function view(d:CoursePaymentLink,admin=false){const p=d.checkoutId?await deps.payment(d.checkoutId):null;const order=d.checkoutId?await deps.store.get<ProductsCheckout>(`checkout:${d.checkoutId}`):null;return {id:d.id,title:d.title,amountMinor:d.unitAmountMinor*d.enrollments.length,currency:'RON',fulfilled:order?.state==='paid'&&order.fulfilledVersion===order.paymentVersion,expiresAt:d.expiresAt,state:p?.state??(d.state==='started'?'starting':Date.parse(d.expiresAt)<=now()?'expired':'open'),...(admin?{token:signature(d)}:{}),hostedUrl:p?.state==='requires-action'?p.hostedUrl:undefined};}
 return {
  async adminGet(offeringId:string,enrollmentId:string){const id=coursePaymentLinkId(offeringId,await deps.bookingId(offeringId,enrollmentId)),d=await deps.store.get<CoursePaymentLink>(`payment-link:${id}`);return d?view(d,true):null;},
  async create(offeringId:string,enrollmentId:string,body:any,actor:string){
   if(!body||typeof body._rev!=='string'||!Number.isInteger(body.days)||body.days<1||body.days>30||Object.keys(body).some(k=>!['_rev','days'].includes(k)))throw new PaymentsError(422,'Alege o valabilitate între 1 și 30 de zile.');
   const target=await deps.target(offeringId,enrollmentId,body._rev),id=coursePaymentLinkId(offeringId,target.bookingId);
   const existing=await deps.store.get<CoursePaymentLink>(`payment-link:${id}`);
   if(existing?.state==='started')return view(existing,true);
   if(existing&&Date.parse(existing.expiresAt)>now()&&JSON.stringify(existing.enrollments)===JSON.stringify(target.enrollments)&&existing.unitAmountMinor===target.unitAmountMinor&&existing.productId===target.productId)return view(existing,true);
   const d:CoursePaymentLink={...target,_id:`payment-link:${id}`,...(existing?{_rev:existing._rev}:{}),type:'products_payment_link',nonce:randomBytes(24).toString('base64url'),id,createdBy:actor,createdAt:new Date(now()).toISOString(),expiresAt:new Date(now()+body.days*86400000).toISOString(),state:'open'};
   signature(d);return view(await deps.store.save(d),true);
  },
  async status(id:string,token:string){return view(await authorize(id,token));},
  async pay(id:string,token:string,billing:unknown){
   let d=await authorize(id,token);
   const normalizedBilling=normalizePaymentBilling(billing);
   const checkoutId=createHash('sha256').update(JSON.stringify(['courses',d.userId,`booking-${d.id}`])).digest('hex');
   if(Date.parse(d.expiresAt)<=now()&&!await deps.payment(checkoutId))throw new PaymentsError(410,'Linkul a expirat. Cere un link nou organizatorului.');
   if(d.state==='open'){
    const current=await deps.target(d.offeringId,d.enrollments[0].id);
    if(current.bookingId!==d.bookingId||current.userId!==d.userId||JSON.stringify(current.enrollments)!==JSON.stringify(d.enrollments)||current.productId!==d.productId)throw new PaymentsError(409,'Înscrierea s-a schimbat. Cere organizatorului să actualizeze linkul de plată.');
    if(Date.parse(d.expiresAt)<=now())throw new PaymentsError(410,'Linkul a expirat. Cere un link nou organizatorului.');
    // CAS freezes the original quote and enrollment snapshot before checkout starts.
    d=await deps.store.save({...d,state:'started',checkoutId});
   }
   const result=await deps.start(d,normalizedBilling);
   for(let attempt=0;attempt<4;attempt++){
    const current=await get(id);if(current.checkoutId)break;
    try{await deps.store.save({...current,checkoutId:result.id});break;}catch(e){if(!(e instanceof PaymentsError)||e.statusCode!==409||attempt===3)throw e;}
   }
   return result;
  },
 };
}
