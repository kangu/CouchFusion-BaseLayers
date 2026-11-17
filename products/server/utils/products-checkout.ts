import { createHash } from 'node:crypto';
import { PaymentsError, paymentMinorUnits, type PaymentBilling, type PaymentDocument } from '../../../payments/server/utils/payments-model';
import { normalizePaymentBilling } from '../../../payments/server/utils/payments-netopia';
import type { CoursePaymentLink } from './products-payment-links';
import type { ProductDocument } from '../../utils/product';
export interface CheckoutAttendee {attendeeName:string;guardianConfirmed:boolean;participation:'self'|'gift'|'guest';attendeeEmail:string;giftMessage:string}
export interface ProductsCheckout {
 _id:string;_rev?:string;type:'products_checkout';id:string;userId:string;offeringId:string;productId:string;title:string;bookingId:string;
 existingEnrollments?:Array<{id:string;updatedAt:string}>;paymentLinkId?:string;
 attendees:CheckoutAttendee[];billing:PaymentBilling;fingerprint:string;amountMinor:number;currency:'RON';unitAmountMinor:number;
 state:'prepared'|'held'|'paid'|'review';paymentVersion:number;fulfilledVersion:number;createdAt:string;
}
export interface CheckoutStore {get<T>(id:string):Promise<T|null>;save<T extends {_id:string;_rev?:string}>(d:T):Promise<T>}
export function productsCoursePrice(product:ProductDocument|null,currency:string){
 if(!product||product.status!=='published'||product.productType!=='simple'||product.manageStock||product.stockStatus!=='instock'||currency!=='RON')throw new PaymentsError(409,'A published, in-stock simple course product priced in RON is required; course seats manage capacity.');
 return paymentMinorUnits(product.salePrice??product.regularPrice);
}
export function normalizeProductsBooking(body:unknown){
 const r=body as any;
 if(!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).some(k=>!['bookingId','attendees','billing','expectedAmountMinor'].includes(k))||typeof r.bookingId!=='string'||!/^[a-zA-Z0-9_-]{8,100}$/.test(r.bookingId)||!Number.isSafeInteger(r.expectedAmountMinor)||r.expectedAmountMinor<1)throw new PaymentsError(422,'Invalid booking.');
 if(!Array.isArray(r.attendees)||r.attendees.length<1||r.attendees.length>5)throw new PaymentsError(422,'One to five attendees required.');
 const attendees:CheckoutAttendee[]=r.attendees.map((e:any)=>{
  if(!e||typeof e!=='object'||Object.keys(e).some(k=>!['attendeeName','guardianConfirmed','participation','attendeeEmail','giftMessage'].includes(k)))throw new PaymentsError(422,'Invalid attendee.');
  const text=(key:string,max:number)=>{if(e[key]!==undefined&&typeof e[key]!=='string'||String(e[key]??'').length>max)throw new PaymentsError(422,'Invalid attendee.');return String(e[key]??'').trim();};
  const attendeeName=text('attendeeName',200),attendeeEmail=text('attendeeEmail',254),giftMessage=text('giftMessage',1000),participation=e.participation??'self';
  if(!attendeeName||!['self','gift','guest'].includes(participation)||participation==='gift'&&!attendeeEmail||attendeeEmail&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(attendeeEmail))throw new PaymentsError(422,'Valid attendee name and recipient email required.');
  return {attendeeName,attendeeEmail,giftMessage,participation,guardianConfirmed:e.guardianConfirmed===true};
 });
 if(new Set(attendees.map(e=>e.attendeeName.toLowerCase())).size!==attendees.length)throw new PaymentsError(422,'Each attendee must be unique.');
 return {bookingId:r.bookingId as string,attendees,billing:normalizePaymentBilling(r.billing),expectedAmountMinor:r.expectedAmountMinor as number};
}
export function createProductsCheckoutService(deps:{store:CheckoutStore;price:(offeringId:string)=>Promise<{productId:string;title:string;unitAmountMinor:number}>;reserve:(o:ProductsCheckout,action:'hold'|'confirm'|'revoke',version:number)=>Promise<unknown>;payments:{start:(input:any)=>Promise<PaymentDocument>;get:(id:string)=>Promise<PaymentDocument|null>}}){
 async function mutate(id:string,fn:(d:ProductsCheckout)=>ProductsCheckout){
  for(let i=0;i<8;i++){const d=await deps.store.get<ProductsCheckout>(`checkout:${id}`);if(!d)throw new PaymentsError(404,'Checkout not found.');try{return await deps.store.save(fn(d));}catch(e){if(!(e instanceof PaymentsError)||e.statusCode!==409||i===7)throw e;}}
  throw new PaymentsError(409,'Checkout changed.');
 }
 return {
  async startBooking(link:CoursePaymentLink,billing:unknown){
   return this.start(link.offeringId,{bookingId:`booking-${link.id}`,attendees:link.enrollments.map(e=>e.attendee),billing,expectedAmountMinor:link.unitAmountMinor*link.enrollments.length},link.userId,link);
  },
  async start(offeringId:string,body:unknown,userId:string,booking?:CoursePaymentLink){
   const input=normalizeProductsBooking(body),id=createHash('sha256').update(JSON.stringify(['courses',userId,input.bookingId])).digest('hex');
   const fingerprint=createHash('sha256').update(JSON.stringify({offeringId,...input})).digest('hex');
   let order=await deps.store.get<ProductsCheckout>(`checkout:${id}`);
   if(!order){
    const price=booking?{productId:booking.productId,title:booking.title,unitAmountMinor:booking.unitAmountMinor}:await deps.price(offeringId),amountMinor=price.unitAmountMinor*input.attendees.length;
    if(amountMinor!==input.expectedAmountMinor)throw new PaymentsError(409,'Prețul s-a schimbat. Reîncarcă oferta înainte de plată.');
    const draft:ProductsCheckout={_id:`checkout:${id}`,type:'products_checkout',...(booking?{existingEnrollments:booking.enrollments.map(e=>({id:e.id,updatedAt:e.updatedAt})),paymentLinkId:booking.id}:{}),id,userId,offeringId,...price,...input,fingerprint,amountMinor,currency:'RON',state:'prepared',paymentVersion:0,fulfilledVersion:0,createdAt:new Date().toISOString()};
    try{order=await deps.store.save(draft);}catch(e){if(!(e instanceof PaymentsError)||e.statusCode!==409)throw e;order=await deps.store.get<ProductsCheckout>(draft._id);}
   }
   if(!order||order.fingerprint!==fingerprint||order.userId!==userId)throw new PaymentsError(409,'Booking details changed. Start a new booking.');
   if(order.state==='prepared'){
    await deps.reserve(order,'hold',1);
    order=await mutate(id,o=>o.state==='prepared'?{...o,state:'held'}:o);
   }
   const payment=await deps.payments.start({id,purchase:{namespace:'products-course-checkout',id,generation:1},amountMinor:order.amountMinor,currency:order.currency,description:order.title,billing:order.billing,...(order.paymentLinkId?{returnPath:`/plata/inscriere/${order.paymentLinkId}`}:{})});
   return {id,state:payment.state,hostedUrl:payment.state==='requires-action'?payment.hostedUrl:undefined,amountMinor:order.amountMinor,currency:order.currency};
  },
  async status(id:string,userId:string){
   const o=await deps.store.get<ProductsCheckout>(`checkout:${id}`);if(!o||o.userId!==userId)throw new PaymentsError(404,'Checkout not found.');
   const p=await deps.payments.get(id);
   return {id,title:o.title,state:p?.state??'starting',fulfilled:o.state==='paid'&&o.fulfilledVersion===o.paymentVersion,amountMinor:o.amountMinor,currency:o.currency,attendeeCount:o.attendees.length,hostedUrl:p?.state==='requires-action'?p.hostedUrl:undefined};
  },
  async consume(payment:PaymentDocument){
   if(payment.purchase.namespace!=='products-course-checkout'||payment.purchase.generation!==1||payment.purchase.id!==payment.id)throw new PaymentsError(409,'Unsupported purchase.');
   let order=await mutate(payment.id,o=>{
    if(o.amountMinor!==payment.amountMinor||o.currency!==payment.currency)throw new PaymentsError(409,'Checkout total mismatch.');
    return o.paymentVersion>=payment.version?o:{...o,state:payment.state==='paid'?'paid':'review',paymentVersion:payment.version};
   });
   if(order.paymentVersion!==payment.version||order.fulfilledVersion>=payment.version)return;
   await deps.reserve(order,payment.state==='paid'?'confirm':'revoke',payment.version+1);
   await mutate(order.id,o=>({...o,fulfilledVersion:Math.max(o.fulfilledVersion,payment.version)}));
  },
 };
}
