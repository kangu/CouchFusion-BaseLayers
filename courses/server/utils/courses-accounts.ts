import { useRuntimeConfig } from '#database/http';
import { couchDBRequest } from '../../../database/utils/couchdb';
import { CoursesError } from '../../utils/courses';
function connection() {
 const c=useRuntimeConfig(); const baseUrl=String(c.couchUrl??process.env.COUCHDB_URL??'http://127.0.0.1:5984').replace(/\/$/,'');
 return {baseUrl,prefix:String(c.dbLoginPrefix??''),adminAuth:c.couchAdminAuth as string|undefined};
}
export async function coursesAccountLookup(query:Record<string,unknown>) {
 const c=connection();if(!c.prefix)throw new CoursesError(503,'Account lookup unavailable.');
 const search=query.search??'';if(typeof search!=='string'||search.length>120)throw new CoursesError(400,'Invalid account search.');
 const prefix='org.couchdb.user:'+c.prefix+search.trim().toLowerCase();
 const q=new URLSearchParams({startkey:JSON.stringify(prefix),endkey:JSON.stringify(prefix+'\uffff'),include_docs:'false',limit:'21'});
 const r=await couchDBRequest(c.baseUrl+'/_users/_all_docs?'+q,{signal:AbortSignal.timeout(10000)},c);
 if(!r.ok)throw new CoursesError(503,'Account lookup unavailable.');
 const rows=(await r.json()).rows;
 return {items:rows.slice(0,20).map((r:any)=>({id:r.id.slice('org.couchdb.user:'.length),label:r.id.slice(('org.couchdb.user:'+c.prefix).length)})),hasMore:rows.length>20};
}
export async function requireCoursesAccount(userId:unknown) {
 const c=connection();if(!c.prefix||typeof userId!=='string'||!userId.startsWith(c.prefix)||userId.length>200)throw new CoursesError(422,'Select an account for this site.',{userId:'Select an existing account.'});
 const r=await couchDBRequest(c.baseUrl+'/_users/'+encodeURIComponent('org.couchdb.user:'+userId),{method:'HEAD',signal:AbortSignal.timeout(10000)},c);
 if(r.status===404)throw new CoursesError(422,'Account not found.',{userId:'Select an existing account or ask the organizer to register first.'});
 if(!r.ok)throw new CoursesError(503,'Account lookup unavailable.');
}
