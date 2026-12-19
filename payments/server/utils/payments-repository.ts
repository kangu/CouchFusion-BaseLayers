import { couchDBRequest } from '../../../database/utils/couchdb';
import { PaymentsError, type PaymentDocument, type PaymentsRepository } from './payments-model';
/** Small private CAS store, also used by immutable commerce checkouts. No database scans. */
export function createPaymentsDocumentStore(options:{baseUrl:string;prefix:string;adminAuth?:string},suffix='payments'){
 if(!/^[a-z][a-z0-9_-]*$/.test(options.prefix)||!['payments','products'].includes(suffix))throw new PaymentsError(503,'Invalid storage configuration.');
 const base=`${options.baseUrl.replace(/\/$/,'')}/${options.prefix}-${suffix}`;
 const request=(path:string,init:RequestInit={})=>couchDBRequest(base+path,{...init,signal:AbortSignal.timeout(10000)},options);
 let ready:Promise<void>|undefined;
 async function ensure(){await(ready??=(async()=>{
  const create=await request('',{method:'PUT'});if(!create.ok&&create.status!==412)throw new PaymentsError(503,'Storage unavailable.');
  const sec=await request('/_security',{method:'PUT',body:JSON.stringify({admins:{names:[],roles:['_admin']},members:{names:[],roles:['_admin']}})});if(!sec.ok)throw new PaymentsError(503,'Cannot protect payment storage.');
  const views={...(suffix==='products'?{invoice_pending:{map:"function(d){if((d.type==='products_checkout'||d.type==='products_manual_invoice')&&d.invoice&&d.invoice.state==='queued')emit(d.id,null);}"},invoices:{map:"function(d){if((d.type==='products_checkout'||d.type==='products_manual_invoice')&&d.invoice)emit(d.id,{id:d.id,type:d.type,_rev:d._rev,title:d.title,state:d.state,billing:{firstName:d.billing.firstName,lastName:d.billing.lastName,email:d.billing.email},amountMinor:d.amountMinor,currency:d.currency,source:d.source,invoice:{state:d.invoice.state,queuedAt:d.invoice.queuedAt,attemptedAt:d.invoice.attemptedAt,issuedAt:d.invoice.issuedAt,reason:d.invoice.reason,result:d.invoice.result,paymentEnvironment:d.invoice.paymentEnvironment}});}"}}:{}),pending:{map:"function(d){if(d.type==='payment'&&d.version>d.deliveredVersion)emit(d.updatedAt,null);}"}};
  for(let i=0;i<4;i++){
   const res=await request('/_design/payments');if(!res.ok&&res.status!==404)throw new PaymentsError(503,'Storage unavailable.');
   const old=res.ok?await res.json():null;if(old&&JSON.stringify(old.views)===JSON.stringify(views))return;
   const save=await request('/_design/payments',{method:'PUT',body:JSON.stringify({_id:'_design/payments',...(old?{_rev:old._rev}:{}),views})});if(save.ok)return;if(save.status!==409)break;
  }throw new PaymentsError(503,'Cannot initialize payment index.');
 })().catch(e=>{ready=undefined;throw e;}));}
 return {
  async get<T>(id:string):Promise<T|null>{await ensure();const r=await request('/'+encodeURIComponent(id));if(r.status===404)return null;if(!r.ok)throw new PaymentsError(503,'Storage unavailable.');return r.json();},
  async save<T extends {_id:string;_rev?:string}>(doc:T):Promise<T>{await ensure();const r=await request('/'+encodeURIComponent(doc._id),{method:'PUT',body:JSON.stringify(doc)});if(r.status===409)throw new PaymentsError(409,'Record changed.');if(!r.ok)throw new PaymentsError(503,'Storage unavailable.');return {...doc,_rev:(await r.json()).rev};},
  async invoiceQueue<T>():Promise<T[]>{await ensure();const r=await request('/_design/payments/_view/invoice_pending?limit=2&include_docs=true');if(!r.ok)throw new PaymentsError(503,'Invoice queue unavailable.');return (await r.json()).rows.map((v:any)=>v.doc);},
  async invoiceList<T>(limit:number):Promise<T[]>{await ensure();const q=new URLSearchParams({limit:String(Math.max(1,Math.min(limit,10001))),include_docs:'false'});const r=await request('/_design/payments/_view/invoices?'+q);if(!r.ok)throw new PaymentsError(503,'Invoice index unavailable.');return (await r.json()).rows.map((v:any)=>v.value);},
  async pending<T>():Promise<T[]>{await ensure();const r=await request('/_design/payments/_view/pending?limit=20&include_docs=true');if(!r.ok)throw new PaymentsError(503,'Storage unavailable.');return (await r.json()).rows.map((v:any)=>v.doc);},
 };
}
export function createPaymentsRepository(options:Parameters<typeof createPaymentsDocumentStore>[0]):PaymentsRepository{
 const store=createPaymentsDocumentStore(options);
 return {get:id=>store.get<PaymentDocument>(`payment:${id}`),save:doc=>store.save(doc),pending:()=>store.pending<PaymentDocument>()};
}
