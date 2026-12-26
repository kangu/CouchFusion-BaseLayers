import { useRuntimeConfig } from '#database/http';
import { createHash } from 'node:crypto';
import { couchDBRequest } from '#database/utils/couchdb';
import { getEmailTemplatePrefix } from './email-templates';
export function renderEmailTemplate(source:string,payload:Record<string,string>,html=true) {
 const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
 return source.replace(/{{\s*([\w.-]+)\s*}}/g,(_,key)=>{if(!(key in payload))throw new Error(`Missing email parameter: ${key}`);return html?escape(payload[key]):payload[key].replace(/[\r\n]/g,' ');});
}
/** Deterministic delivery document: retries cannot enqueue a second email for an event/recipient. */
export async function queueIdempotentTemplateEmail(input:{templateName:string;to:string;eventId:string;payload:Record<string,string>}) {
 const config=useRuntimeConfig();
 const base=String(config.couchUrl??process.env.COUCHDB_URL??'http://localhost:5984').replace(/\/$/,'');
 const connection={baseUrl:base,adminAuth:config.couchAdminAuth as string|undefined};
 const prefix=getEmailTemplatePrefix(String(config.dbLoginPrefix??''));
 const template=await couchDBRequest(`${base}/email-sender/${encodeURIComponent(prefix+input.templateName)}`,{signal:AbortSignal.timeout(10000)},connection);
 if(!template.ok)throw new Error('Email template unavailable.');
 const doc=await template.json();
 if(!doc.html||!doc.subject)throw new Error('Email template is incomplete.');
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.to))throw new Error('Invalid recipient.');
 const id='delivery-courses-'+createHash('sha256').update(`${prefix}|${input.eventId}|${input.to}`).digest('hex');
 const email={_id:id,type:'email',to:input.to,subject:renderEmailTemplate(doc.subject,input.payload,false),body:renderEmailTemplate(doc.html,input.payload),created_at:new Date().toISOString(),done:false};
 const result=await couchDBRequest(`${base}/email-sender/${id}`,{method:'PUT',body:JSON.stringify(email),signal:AbortSignal.timeout(10000)},connection);
 if(!result.ok&&result.status!==409)throw new Error('Email queue unavailable.');
 return {id};
}
