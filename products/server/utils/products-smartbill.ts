import { PaymentsError } from '../../../payments/server/utils/payments-model';
import type { ProductsCheckout } from './products-checkout';
export interface SmartBillConfig {enabled:boolean|string;email:string;token:string;companyVatCode:string;seriesName:string;taxName:string;taxPercentage:string;measuringUnitName:string;mode:'draft'|'invoice';
 /** Optional: the VAT used by products in the "Reduced rate" / "Zero rate" tax class, and the unit for goods (not virtual). */
 reducedTaxName?:string;reducedTaxPercentage?:string;zeroTaxName?:string;zeroTaxPercentage?:string;goodsMeasuringUnitName?:string}
export interface SmartBillInvoice {documentId:number;series:string;number:string;documentUrl:string;documentViewUrl:string;isDraft:boolean}
export function smartBillReadiness(c:SmartBillConfig){
 const missing=['email','token','companyVatCode','seriesName','taxName','taxPercentage','measuringUnitName'].filter(k=>typeof c[k as keyof SmartBillConfig]!=='string'||!String(c[k as keyof SmartBillConfig]).trim());
 if(c.email&&!/^[^@\s:]+@[^@\s]+\.[^@\s]+$/.test(c.email))missing.push('valid API email');
 if(c.taxPercentage&&(!/^\d+(\.\d{1,2})?$/.test(c.taxPercentage)||Number(c.taxPercentage)>100))missing.push('valid tax percentage');
 if(!['draft','invoice'].includes(c.mode))missing.push('valid mode');
 for(const k of ['reducedTaxPercentage','zeroTaxPercentage'] as const){const v=c[k];if(v&&(!/^\d+(\.\d{1,2})?$/.test(v)||Number(v)>100))missing.push(`valid ${k}`);}
 return {enabled:String(c.enabled)==='true',ready:missing.length===0,missing,mode:c.mode,provider:'smartbill'};
}
export function smartBillPayload(o:ProductsCheckout,c:SmartBillConfig,environment:string,now=new Date()){
 if(!smartBillReadiness(c).ready)throw new PaymentsError(503,'SmartBill configuration is incomplete.');
 if(o.state!=='paid'||o.currency!=='RON'||!Number.isSafeInteger(o.amountMinor)||o.amountMinor<1||!o.attendees.length||o.attendees.length>5||o.unitAmountMinor*o.attendees.length!==o.amountMinor)throw new PaymentsError(409,'Invoice requires a valid paid checkout.');
 if(c.mode==='invoice'&&environment!=='live')throw new PaymentsError(409,'Sandbox payments cannot produce final invoices.');
 const billing=o.billing;
 if(billing.country!==642)throw new PaymentsError(422,'Romanian individual billing required.');
 // Match Bucharest sector semantics without inventing address data.
 const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 let city=billing.city,county=billing.state;
 if(normalize(city)==='bucuresti'){
  const sector=normalize(county).match(/^(?:sector\s*)?([1-6])$/);
  if(!sector)throw new PaymentsError(422,'Bucharest billing needs Sector 1–6 in the county/sector field.');
  county='Bucuresti';city=`Sector ${sector[1]}`;
 }else if(normalize(county)==='bucuresti'){
  const sector=normalize(city).match(/^sector\s*([1-6])$/);if(!sector)throw new PaymentsError(422,'Bucharest billing needs a sector.');city=`Sector ${sector[1]}`;county='Bucuresti';
 }
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Bucharest',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 return {
  companyVatCode:c.companyVatCode,seriesName:c.seriesName,issueDate:date,dueDate:date,isDraft:c.mode==='draft',currency:'RON',precision:2,language:'RO',useStock:false,sendEmail:false,
  client:{name:`${billing.firstName} ${billing.lastName}`,address:billing.details,city,county,country:'Romania',email:billing.email,phone:billing.phone,isTaxPayer:false,saveToDb:false},
  products:[{name:o.title,code:`course-${o.productId}`,quantity:o.attendees.length,price:o.unitAmountMinor/100,currency:'RON',measuringUnitName:c.measuringUnitName,isService:true,isTaxIncluded:true,taxName:c.taxName,taxPercentage:Number(c.taxPercentage),saveToDb:false}],
  observations:`Comanda ${o.id}`,
  ...(c.mode==='invoice'?{payment:{value:o.amountMinor/100,type:'Card online',isCash:false},paymentDate:date}:{}),
 };
}
export type SmartBillPayload=ReturnType<typeof smartBillPayload>;
const base='https://ws.smartbill.ro/SBORO/api';
function safeUrl(value:unknown){if(!value)return '';try{const u=new URL(String(value));if(u.protocol==='https:'&&u.hostname==='cloud.smartbill.ro'&&!u.port&&!u.username&&!u.password)return u.href;}catch{}throw new PaymentsError(502,'Invalid SmartBill document URL.');}
export function createSmartBillProvider(config:SmartBillConfig,transport:typeof fetch=fetch){
 async function call(path:string,body?:unknown){
  if(!config.email||!config.token||!config.companyVatCode)throw new PaymentsError(503,'SmartBill credentials are missing.');
  const r=await transport(base+path,{method:body?'POST':'GET',headers:{Authorization:`Basic ${Buffer.from(`${config.email}:${config.token}`).toString('base64')}`,'Content-Type':'application/json',Accept:'application/json'},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(20000)});
  const reader=r.body?.getReader();if(!reader)throw new PaymentsError(502,'Empty SmartBill response.');
  const chunks:Uint8Array[]=[];let length=0;try{while(true){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>262144)throw new PaymentsError(502,'SmartBill response too large.');chunks.push(part.value);}}finally{await reader.cancel();}
  let data:any;try{data=JSON.parse(Buffer.concat(chunks).toString());}catch{throw new PaymentsError(502,'Unreadable SmartBill response.');}
  // V1 may return HTTP 200 with errorText. Never leak a provider response or credentials.
  if(!r.ok||typeof data.errorText!=='string'||data.errorText.trim()||data.errors)throw new PaymentsError(502,`SmartBill request needs review (HTTP ${r.status}).`);
  return data;
 }
 return {
  async issue(payload:SmartBillPayload):Promise<SmartBillInvoice>{
   const d=await call('/invoice/v2',payload);
   if(!Number.isSafeInteger(d.documentId)||d.documentId<=0||typeof d.series!=='string'||d.series!==payload.seriesName||(!payload.isDraft&&(typeof d.number!=='string'||!d.number)))throw new PaymentsError(502,'Incomplete SmartBill invoice response.');
   return {documentId:d.documentId,series:d.series,number:typeof d.number==='string'?d.number:'',documentUrl:safeUrl(d.documentUrl),documentViewUrl:safeUrl(d.documentViewUrl),isDraft:payload.isDraft};
  },
  async pdf(companyVatCode:string,series:string,number:string){
   if(companyVatCode!==config.companyVatCode||!series||!number||!config.email||!config.token)throw new PaymentsError(409,'Invoice company or identity does not match configuration.');
   const q=new URLSearchParams({cif:companyVatCode,seriesname:series,number});
   const r=await transport(`${base}/invoice/pdf?${q}`,{headers:{Authorization:`Basic ${Buffer.from(`${config.email}:${config.token}`).toString('base64')}`,Accept:'application/octet-stream'},redirect:'error',signal:AbortSignal.timeout(20000)});
   if(!r.ok||!r.body)throw new PaymentsError(502,'Invoice PDF unavailable.');
   const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
   try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>8*1024*1024)throw new PaymentsError(502,'Invoice PDF too large.');chunks.push(part.value);}}finally{await reader.cancel();}
   const pdf=Buffer.concat(chunks);if(pdf.subarray(0,5).toString()!=='%PDF-')throw new PaymentsError(502,'Invalid invoice PDF.');return pdf;
  },
  async configuration(){
   const q=`?cif=${encodeURIComponent(config.companyVatCode)}`;
   const series=await call('/series'+q+'&type=f');const taxes=await call('/tax'+q);
   if(!Array.isArray(series.list)||!Array.isArray(taxes.taxes))throw new PaymentsError(502,'Invalid SmartBill configuration response.');
   return {series:series.list.map((s:any)=>({name:String(s.name??''),type:String(s.type??'')})),taxes:taxes.taxes.map((t:any)=>({name:String(t.name??''),percentage:Number(t.percentage)}))};
  },
 };
}
