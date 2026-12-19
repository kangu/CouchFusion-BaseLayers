import { createHash } from 'node:crypto';
import { PaymentsError } from '../../../payments/server/utils/payments-model';
import { normalizePaymentBilling } from '../../../payments/server/utils/payments-netopia';
import { smartBillPayload, type SmartBillConfig } from './products-smartbill';
import type { OrderDocument } from '../../utils/order';
import type { Product, TaxClass } from '../../utils/product';

const TAX_CLASSES: TaxClass[] = ['', 'reduced-rate', 'zero-rate'];
const LINE_KEYS = ['name', 'quantity', 'unitAmountMinor', 'taxClass', 'isService', 'code', 'productId'];

/** One invoice line. `taxClass` picks the VAT rate, `isService` the unit (books are goods). */
export interface ManualInvoiceLine {name:string;quantity:number;unitAmountMinor:number;taxClass?:TaxClass;isService?:boolean;code?:string;productId?:string}

function normalizeLine(l:any):ManualInvoiceLine{
 if(!l||Object.keys(l).some(k=>!LINE_KEYS.includes(k))||typeof l.name!=='string'||!l.name.trim()||l.name.length>300||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>10000||!Number.isSafeInteger(l.unitAmountMinor)||l.unitAmountMinor<1)throw new PaymentsError(422,'Each line needs a description, positive whole quantity and price in bani.');
 if(l.taxClass!==undefined&&!TAX_CLASSES.includes(l.taxClass))throw new PaymentsError(422,'Unknown VAT class on an invoice line.');
 if(l.isService!==undefined&&typeof l.isService!=='boolean')throw new PaymentsError(422,'Invalid line type.');
 if(l.code!==undefined&&(typeof l.code!=='string'||!/^[\w.\-]{1,100}$/.test(l.code)))throw new PaymentsError(422,'Invalid product code on an invoice line.');
 if(l.productId!==undefined&&(typeof l.productId!=='string'||!/^[\w\-]{1,100}$/.test(l.productId)))throw new PaymentsError(422,'Invalid product on an invoice line.');
 return {name:l.name.trim(),quantity:l.quantity,unitAmountMinor:l.unitAmountMinor,...(l.taxClass!==undefined?{taxClass:l.taxClass}:{}),...(l.isService!==undefined?{isService:l.isService}:{}),...(l.code?{code:l.code}:{}),...(l.productId?{productId:l.productId}:{})};
}

export function normalizeManualInvoice(body:any){
 if(!body||typeof body!=='object'||Object.keys(body).some(k=>!['id','key','_rev','billing','lines','notes'].includes(k))||typeof body.key!=='string'||!/^[a-zA-Z0-9_-]{8,100}$/.test(body.key))throw new PaymentsError(422,'Invalid invoice form.');
 const billing=normalizePaymentBilling(body.billing);
 if(!Array.isArray(body.lines)||!body.lines.length||body.lines.length>50)throw new PaymentsError(422,'Add between 1 and 50 invoice lines.');
 const lines=body.lines.map(normalizeLine);
 const amountMinor=lines.reduce((sum:number,l:ManualInvoiceLine)=>sum+l.quantity*l.unitAmountMinor,0);
 if(!Number.isSafeInteger(amountMinor)||amountMinor>100000000)throw new PaymentsError(422,'Invoice total is too large.');
 if(body.notes!==undefined&&(typeof body.notes!=='string'||body.notes.length>1000))throw new PaymentsError(422,'Notes must be at most 1000 characters.');
 return {key:body.key,billing,lines,notes:body.notes??'',amountMinor};
}
/** Separate financial document; no order/payment/seat is fabricated for a manual invoice. */
export function manualInvoiceDocument(body:any,actor:string,now=new Date().toISOString()){
 const data=normalizeManualInvoice(body),id=createHash('sha256').update(JSON.stringify(['manual-invoice',actor,data.key])).digest('hex');
 return {...data,_id:`checkout:${id}`,id,type:'products_manual_invoice',createdBy:actor,createdAt:now,currency:'RON',title:data.lines.map((l:any)=>l.name).join(' · '),state:'manual',invoice:{state:'local-draft',queuedAt:now,paymentEnvironment:'manual',paymentVersion:0,paidAt:''}};
}

// --- Invoices for shop orders -------------------------------------------------------------

/** One invoice per order: the same order always maps to the same invoice document. */
export const orderInvoiceId=(number:number)=>createHash('sha256').update(JSON.stringify(['order-invoice',number])).digest('hex');
/** Order states in which the customer has paid (WooCommerce: processing and completed). */
const PAID_ORDER_STATES=['processing','completed'];

/**
 * A local invoice draft for a shop order: billing from the order, one line per item (VAT class
 * and goods/service from the product as it is now), shipping as a "Transport" line, and the
 * payment when the order is paid. Products of any category (books, course editions, trips)
 * can share one order, so one invoice.
 */
export function orderInvoiceDocument(order:OrderDocument,products:Map<string,Pick<Product,'taxClass'|'virtual'>>,actor:string,now=new Date().toISOString()){
 if(order.currency!=='RON')throw new PaymentsError(422,'Only RON orders can be invoiced.');
 if(['cancelled','refunded'].includes(order.status))throw new PaymentsError(409,'Cancelled or refunded orders are not invoiced.');
 if(!order.items.length)throw new PaymentsError(422,'The order has no items.');
 const b=order.billing;
 if(b.company?.trim())throw new PaymentsError(422,'Company billing is not supported for order invoices.');
 const country=b.country?.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(!['romania','ro','rou','642'].includes(country))throw new PaymentsError(422,'A Romanian billing country is required for this invoice.');
 const billing={firstName:b.firstName,lastName:b.lastName,email:b.email,phone:b.phone,city:b.city,state:b.state,postalCode:b.postcode,details:[b.address1,b.address2].filter(Boolean).join(', ')};
 const missing=Object.entries(billing).filter(([,v])=>!String(v??'').trim()).map(([k])=>k);
 if(missing.length)throw new PaymentsError(422,`Complete the order's billing details first (${missing.join(', ')}).`);
 const lines:any[]=order.items.map(item=>{
  const product=products.get(item.productId);
  return {name:item.name,quantity:item.quantity,unitAmountMinor:Math.round(item.price*100),taxClass:product?.taxClass??'',isService:product?.virtual===true,...(item.sku&&/^[\w.\-]{1,100}$/.test(item.sku)?{code:item.sku}:{}),productId:item.productId};
 });
 if(order.shippingTotal>0)lines.push({name:'Transport',quantity:1,unitAmountMinor:Math.round(order.shippingTotal*100),taxClass:'',isService:true,code:'transport'});
 const doc=manualInvoiceDocument({key:`order-invoice-${order.number}`,billing,lines,notes:`Comanda #${order.number}`},actor,now);
 const id=orderInvoiceId(order.number);
 const paid=PAID_ORDER_STATES.includes(order.status)&&order.paidAt?{method:order.paymentMethod,paidAt:order.paidAt}:null;
 return {...doc,id,_id:`checkout:${id}`,title:`Comanda #${order.number} · ${doc.title}`,source:{kind:'order',number:order.number},payment:paid,invoice:{...doc.invoice,paidAt:paid?.paidAt??''}};
}

/** Order payment method (free text, WooCommerce titles or Romanian) → SmartBill payment type. */
export function smartBillPaymentType(method:string){
 const m=method.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
 if(/transfer|ordin|bacs/.test(m))return 'Ordin plata';
 if(/ramburs|cash on delivery|\bcod\b/.test(m))return 'Ramburs';
 if(/card/.test(m))return 'Card';
 return 'Alta incasare';
}

function lineTax(taxClass:TaxClass,c:SmartBillConfig){
 if(!taxClass)return {taxName:c.taxName,taxPercentage:Number(c.taxPercentage)};
 const [name,percentage,label]=taxClass==='reduced-rate'?[c.reducedTaxName,c.reducedTaxPercentage,'reduced']:[c.zeroTaxName,c.zeroTaxPercentage,'zero'];
 if(!name?.trim()||!percentage?.trim())throw new PaymentsError(422,`Set the ${label} VAT rate in the SmartBill settings first.`);
 return {taxName:name.trim(),taxPercentage:Number(percentage)};
}

export function manualSmartBillPayload(doc:any,config:SmartBillConfig,now:Date){
 // Reuse the address/tax mapping, then replace lines and the payment record.
 const payload:any=smartBillPayload({...doc,state:'paid',attendees:[{}],unitAmountMinor:doc.amountMinor,productId:'manual'} as any,config,'live',now);
 delete payload.payment;delete payload.paymentDate;
 const template=payload.products[0];
 const products=doc.lines.map((l:any,i:number)=>{
  const service=l.isService!==false;
  return {...template,name:l.name,code:l.code||`manual-${doc.id.slice(0,12)}-${i+1}`,quantity:l.quantity,price:l.unitAmountMinor/100,isService:service,measuringUnitName:service?config.measuringUnitName:(config.goodsMeasuringUnitName?.trim()||'buc'),...lineTax(l.taxClass??'',config)};
 });
 // A paid order: record the payment on a final invoice (drafts carry no payment, as for courses).
 const payment=doc.payment&&config.mode==='invoice'?{payment:{value:doc.amountMinor/100,type:smartBillPaymentType(doc.payment.method??''),isCash:false},paymentDate:payload.issueDate}:{};
 return {...payload,products,observations:doc.notes||`Factura manuală ${doc.id}`,...payment};
}
