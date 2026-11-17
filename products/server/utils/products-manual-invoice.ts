import { createHash } from 'node:crypto';
import { PaymentsError } from '../../../payments/server/utils/payments-model';
import { normalizePaymentBilling } from '../../../payments/server/utils/payments-netopia';
import { smartBillPayload, type SmartBillConfig } from './products-smartbill';
export function normalizeManualInvoice(body:any){
 if(!body||typeof body!=='object'||Object.keys(body).some(k=>!['id','key','_rev','billing','lines','notes'].includes(k))||typeof body.key!=='string'||!/^[a-zA-Z0-9_-]{8,100}$/.test(body.key))throw new PaymentsError(422,'Invalid invoice form.');
 const billing=normalizePaymentBilling(body.billing);
 if(!Array.isArray(body.lines)||!body.lines.length||body.lines.length>50)throw new PaymentsError(422,'Add between 1 and 50 invoice lines.');
 const lines=body.lines.map((l:any)=>{
  if(!l||Object.keys(l).some(k=>!['name','quantity','unitAmountMinor'].includes(k))||typeof l.name!=='string'||!l.name.trim()||l.name.length>300||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>10000||!Number.isSafeInteger(l.unitAmountMinor)||l.unitAmountMinor<1)throw new PaymentsError(422,'Each line needs a description, positive whole quantity and price in bani.');
  return {name:l.name.trim(),quantity:l.quantity,unitAmountMinor:l.unitAmountMinor};
 });
 const amountMinor=lines.reduce((sum:number,l:any)=>sum+l.quantity*l.unitAmountMinor,0);
 if(!Number.isSafeInteger(amountMinor)||amountMinor>100000000)throw new PaymentsError(422,'Invoice total is too large.');
 if(body.notes!==undefined&&(typeof body.notes!=='string'||body.notes.length>1000))throw new PaymentsError(422,'Notes must be at most 1000 characters.');
 return {key:body.key,billing,lines,notes:body.notes??'',amountMinor};
}
/** Separate financial document; no order/payment/seat is fabricated for a manual invoice. */
export function manualInvoiceDocument(body:any,actor:string,now=new Date().toISOString()){
 const data=normalizeManualInvoice(body),id=createHash('sha256').update(JSON.stringify(['manual-invoice',actor,data.key])).digest('hex');
 return {...data,_id:`checkout:${id}`,id,type:'products_manual_invoice',createdBy:actor,createdAt:now,currency:'RON',title:data.lines.map((l:any)=>l.name).join(' · '),state:'manual',invoice:{state:'local-draft',queuedAt:now,paymentEnvironment:'manual',paymentVersion:0,paidAt:''}};
}
export function manualSmartBillPayload(doc:any,config:SmartBillConfig,now:Date){
 // Reuse the address/tax mapping, then replace lines and explicitly remove any payment record.
 const payload=smartBillPayload({...doc,state:'paid',attendees:[{}],unitAmountMinor:doc.amountMinor,productId:'manual'} as any,config,'live',now);
 delete payload.payment;delete payload.paymentDate;
 return {...payload,products:doc.lines.map((l:any,i:number)=>({...payload.products[0],name:l.name,code:`manual-${doc.id.slice(0,12)}-${i+1}`,quantity:l.quantity,price:l.unitAmountMinor/100})),observations:doc.notes||`Factura manuală ${doc.id}`};
}
