import { manualInvoiceDocument, manualSmartBillPayload, orderInvoiceId } from './products-manual-invoice';
import { PaymentsError, type PaymentDocument } from '../../../payments/server/utils/payments-model';
import type { CheckoutStore, ProductsCheckout } from './products-checkout';
import { smartBillPayload, smartBillReadiness, type SmartBillConfig, type SmartBillInvoice, type SmartBillPayload } from './products-smartbill';
export interface ProductsInvoiceJob {
 state:'local-draft'|'queued'|'issuing'|'issued'|'review';queuedAt:string;paymentEnvironment:string;paymentVersion:number;paidAt:string;
 attemptedAt?:string;issuedAt?:string;payload?:SmartBillPayload;result?:SmartBillInvoice;reason?:string;
}
export type InvoicedCheckout=ProductsCheckout&{invoice?:ProductsInvoiceJob};
export interface ProductsInvoiceStore extends CheckoutStore {invoiceQueue():Promise<InvoicedCheckout[]>;invoiceList(limit:number,cursor?:string):Promise<InvoicedCheckout[]>}
export function productsInvoiceSummary(o:InvoicedCheckout,admin=false){
 const j=o.invoice;if(!j)return null;
 return {checkoutId:o.id,state:j.state,mode:j.result?j.result.isDraft?'draft':'invoice':j.payload?j.payload.isDraft?'draft':'invoice':null,series:j.result?.series??'',number:j.result?.number??'',issuedAt:j.issuedAt??null,
  // Drafts and SmartBill edit links never go to customers; the view link is a private bearer URL.
  ...(j.state==='issued'&&j.result&&!j.result.isDraft?{viewUrl:j.result.documentViewUrl}:{}),
  ...(admin?{_rev:o._rev,title:o.title,buyer:`${o.billing.firstName} ${o.billing.lastName}`,email:o.billing.email,amountMinor:o.amountMinor,currency:o.currency,source:(o as any).source?.kind==='order'?'order':(o as any).type==='products_manual_invoice'?'manual':'checkout',orderNumber:(o as any).source?.number??null,queuedAt:j.queuedAt,reason:j.reason??'',attemptedAt:j.attemptedAt??null,documentId:j.result?.documentId??null,editUrl:j.result?.documentUrl??'',paymentEnvironment:j.paymentEnvironment,checkoutState:o.state}:{}),
 };
}
export function createProductsInvoiceService(deps:{store:ProductsInvoiceStore;config:()=>SmartBillConfig;issue:(payload:SmartBillPayload)=>Promise<SmartBillInvoice>;clock?:()=>Date}){
 const clock=deps.clock??(()=>new Date());
 async function mutate(id:string,fn:(o:InvoicedCheckout)=>InvoicedCheckout){
  for(let i=0;i<8;i++){
   const old=await deps.store.get<InvoicedCheckout>(`checkout:${id}`);if(!old)throw new PaymentsError(404,'Checkout not found.');
   const next=fn(old);if(next===old)return old;
   try{return await deps.store.save(next);}catch(e){if(!(e instanceof PaymentsError)||e.statusCode!==409||i===7)throw e;}
  }throw new PaymentsError(409,'Checkout changed.');
 }
 return {
  async manualSave(body:any,actor:string){
   let candidate=manualInvoiceDocument(body,actor,clock().toISOString());
   if(body.id!==undefined){if(typeof body.id!=='string'||!/^[a-f0-9]{64}$/.test(body.id))throw new PaymentsError(422,'Invalid draft ID.');candidate={...candidate,id:body.id,_id:`checkout:${body.id}`};}
   const old=await deps.store.get<any>(candidate._id);
   if(body.id&&!old)throw new PaymentsError(404,'Draft not found.');
   if(old){
    if(old.type!=='products_manual_invoice')throw new PaymentsError(404,'Invoice not found.');
    if(old.invoice.state!=='local-draft')throw new PaymentsError(409,'Submitted invoices cannot be edited locally.');
    if(!body._rev){if(JSON.stringify(old.lines)===JSON.stringify(candidate.lines)&&JSON.stringify(old.billing)===JSON.stringify(candidate.billing)&&old.notes===candidate.notes)return old;throw new PaymentsError(409,'Reload the saved draft before editing.');}
    if(body._rev!==old._rev)throw new PaymentsError(409,'Draft changed. Reload before saving.');
    if(old.source?.kind==='order'&&old.payment&&candidate.amountMinor!==old.amountMinor){
     throw new PaymentsError(422,'The invoice total must match the amount paid for the order.');
    }
   }
   return deps.store.save({...candidate,updatedBy:actor,updatedAt:clock().toISOString(),...(old?{_rev:old._rev,createdBy:old.createdBy,createdAt:old.createdAt,invoice:old.invoice,...(old.source?{source:old.source,payment:old.payment??null,title:`Comanda #${old.source.number} · ${candidate.title}`}:{})}:{})} as any);
  },
  /** Saves the draft built by orderInvoiceDocument once; later calls return the stored invoice. */
  async orderInvoiceSave(doc:any){
   if(doc?.source?.kind!=='order'||doc.id!==orderInvoiceId(doc.source.number))throw new PaymentsError(422,'Invalid order invoice.');
   const old=await deps.store.get<any>(doc._id);if(old)return old;
   try{return await deps.store.save(doc);}catch(e){if(e instanceof PaymentsError&&e.statusCode===409){const won=await deps.store.get<any>(doc._id);if(won)return won;}throw e;}
  },
  async orderInvoiceGet(number:number){const d=await deps.store.get<InvoicedCheckout>(`checkout:${orderInvoiceId(number)}`);return d?productsInvoiceSummary(d,true):null;},
  async manualGet(id:string){const d=await deps.store.get<any>(`checkout:${id}`);if(!d||d.type!=='products_manual_invoice')throw new PaymentsError(404,'Manual invoice not found.');return d;},
  async manualSubmit(id:string,body:any){
   const c=deps.config(),ready=smartBillReadiness(c);
   if(!ready.enabled||!ready.ready)throw new PaymentsError(503,'Configure and enable SmartBill before sending. The local draft is saved.');
   if(!body||Object.keys(body).some(k=>!['_rev','mode'].includes(k))||body.mode!==c.mode)throw new PaymentsError(409,'Invoice mode changed. Review again.');
   const d=await deps.store.get<any>(`checkout:${id}`);if(!d||d.type!=='products_manual_invoice')throw new PaymentsError(404,'Invoice not found.');
   if(d._rev!==body._rev)throw new PaymentsError(409,'Draft changed. Reload before sending.');
   if(d.invoice.state!=='local-draft')return d;
   const payload=manualSmartBillPayload(d,c,clock());
   return deps.store.save({...d,invoice:{...d.invoice,state:'queued',payload,requestedMode:c.mode}});
  },
  async enqueue(p:PaymentDocument){
   if(p.state!=='paid')return;
   if(p.purchase.namespace!=='products-course-checkout'||p.purchase.id!==p.id||p.purchase.generation!==1)throw new PaymentsError(409,'Unsupported invoice purchase.');
   await mutate(p.id,o=>{
    if(o.amountMinor!==p.amountMinor||o.currency!==p.currency)throw new PaymentsError(409,'Invoice total mismatch.');
    if(o.state!=='paid'||o.invoice)return o;
    return {...o,invoice:{state:'queued',queuedAt:clock().toISOString(),paidAt:p.updatedAt,paymentEnvironment:p.environment,paymentVersion:p.version}};
   });
  },
  async issue(id:string){
   const config=deps.config(),r=smartBillReadiness(config);if(!r.enabled||!r.ready)return;
   // No async work between read and CAS claim; only the winning revision performs issuance.
   const old=await deps.store.get<InvoicedCheckout>(`checkout:${id}`);if(!old?.invoice||old.invoice.state!=='queued')return;
   if((old as any).type!=='products_manual_invoice'&&old.state!=='paid'){
    await mutate(id,o=>o.invoice?.state==='queued'?{...o,invoice:{...o.invoice,state:'review',reason:'Payment is no longer confirmed.'}}:o);return;
   }
   let payload:SmartBillPayload;
   try{if((old as any).type==='products_manual_invoice'){payload=old.invoice.payload!;if(!payload||payload.companyVatCode!==config.companyVatCode||payload.isDraft!==(config.mode==='draft'))throw new Error('Configuration changed');}else payload=smartBillPayload(old,config,old.invoice.paymentEnvironment,clock());
    if('paymentDate' in payload)payload.paymentDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Bucharest',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(old.invoice.paidAt));
   }catch{
    await mutate(id,o=>o.invoice?.state==='queued'?{...o,invoice:{...o.invoice,state:'review',reason:'Check billing address, paid total and invoice mode before issuance.'}}:o);return;
   }
   try{await deps.store.save({...old,invoice:{...old.invoice,state:'issuing',payload,attemptedAt:clock().toISOString()}});}catch(e){if(e instanceof PaymentsError&&e.statusCode===409)return;throw e;}
   // Once claimed, ALL uncertain outcomes require reconciliation. No automatic POST retry.
   try{
    const result=await deps.issue(payload);
    await mutate(id,o=>({...o,invoice:{...o.invoice!,state:'issued',result,issuedAt:clock().toISOString(),...((o as any).type!=='products_manual_invoice'&&o.state!=='paid'?{reason:'Payment changed during invoice issuance. Review in SmartBill.'}:{})}}));
   }catch{
    await mutate(id,o=>o.invoice?.state==='issuing'?{...o,invoice:{...o.invoice,state:'review',reason:'Issuance outcome requires SmartBill reconciliation; do not issue again blindly.'}}:o);
   }
  },
  async drain(){
   const ready=smartBillReadiness(deps.config());if(!ready.enabled||!ready.ready)return;
   // Two sequential jobs / 15s keeps well below SmartBill's per-token limit for this worker.
   for(const o of await deps.store.invoiceQueue())try{await this.issue(o.id);}catch{/* Durable state remains; no personal/provider logging. */}
  },
  async status(id:string,userId:string){const o=await deps.store.get<InvoicedCheckout>(`checkout:${id}`);if(!o||o.userId!==userId)throw new PaymentsError(404,'Checkout not found.');return productsInvoiceSummary(o);},
  async pdfIdentity(id:string){const o=await deps.store.get<InvoicedCheckout>(`checkout:${id}`),j=o?.invoice;if(!j||j.state!=='issued'||!j.result?.number||j.result.isDraft||!j.payload)throw new PaymentsError(404,'Final invoice PDF not available.');return {companyVatCode:j.payload.companyVatCode,series:j.result.series,number:j.result.number};},
  async list(limit:number,page=1,search='',status=''){
   const all=await deps.store.invoiceList(10001);if(all.length>10000)throw new PaymentsError(503,'Invoice search limit reached. Use a dedicated index for a larger ledger.');
   const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();const q=normalize(search);
   const rows=all.map(o=>productsInvoiceSummary(o,true)!).filter(r=>(!status||r.state===status)&&(!q||normalize(`${r.buyer} ${r.email} ${r.title} ${r.series} ${r.number} ${r.checkoutId}${r.orderNumber?` comanda ${r.orderNumber} order ${r.orderNumber}`:""}`).includes(q))).sort((a,b)=>String(b.queuedAt).localeCompare(String(a.queuedAt))||a.checkoutId.localeCompare(b.checkoutId));
   const pages=Math.max(1,Math.ceil(rows.length/limit)),current=Math.min(page,pages);return {items:rows.slice((current-1)*limit,current*limit),total:rows.length,page:current,pages};
  },
 };
}
