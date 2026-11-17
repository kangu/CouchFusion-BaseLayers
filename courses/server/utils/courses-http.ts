import { createError, defineEventHandler, getCookie, getHeader, getQuery, getRequestURL, getRouterParam, setHeader, type H3Event } from 'h3';
import { getSession } from '#database/utils/couchdb';
import { CoursesError } from '../../utils/courses';
import { createCoursesRepository } from './courses-repository';
import { createCoursesService } from './courses-service';
export type CoursesService=ReturnType<typeof createCoursesService>;
let coursesNotifier:((offering:import('../../utils/types').Offering)=>Promise<void>)|undefined;
export function registerCoursesNotifier(notifier:typeof coursesNotifier){coursesNotifier=notifier;}
let singleton: {key:string;service:CoursesService}|undefined;
export function getCoursesService():CoursesService {
 const config=useRuntimeConfig();
 const prefix=String(config.dbLoginPrefix??'');
 const baseUrl=String(config.couchUrl??process.env.COUCHDB_URL??'http://127.0.0.1:5984');
 const key=`${baseUrl}/${prefix}/${config.courses?.invitationSecret??''}`;
 if(!singleton||singleton.key!==key)singleton={key,service:createCoursesService(createCoursesRepository({baseUrl,prefix,adminAuth:config.couchAdminAuth as string|undefined}),undefined,async o=>{await coursesNotifier?.(o);},String(config.courses?.invitationSecret??''))};
 return singleton.service;
}
export const coursesParam=(event:H3Event,name:string)=>String(getRouterParam(event,name)??'');
export const coursesQuery=(event:H3Event)=>getQuery(event) as Record<string,unknown>;
export const coursesEnrollmentParam=(event:H3Event)=>{
 const value=getQuery(event).enrollmentId;if(value===undefined)return undefined;
 if(typeof value!=='string'||value.length>120)throw new CoursesError(400,'Invalid enrollment.');return value;
};
export async function requireCoursesIdentity(event:H3Event,admin=false){
 const token=getCookie(event,'AuthSession'), session=token?await getSession({authSessionCookie:token}):null;
 if(!session?.userCtx?.name || admin&&!session.userCtx.roles?.includes('admin'))throw new CoursesError(admin?404:401,admin?'Not found':'Please sign in.');
 return session.userCtx.name;
}
export function assertCoursesOrigin(event:H3Event){
 const origin=getHeader(event,'origin'),config=useRuntimeConfig();
 const configured=String(config.courses?.allowedOrigins??'').split(',').map(s=>s.trim()).filter(Boolean);
 const allowed=configured.length?configured:[getRequestURL(event,{xForwardedHost:false,xForwardedProto:false}).origin];
 if(!origin||!allowed.includes(origin))throw new CoursesError(403,'Request origin is not allowed.');
 if(getHeader(event,'sec-fetch-site')==='cross-site')throw new CoursesError(403,'Cross-site writes are not allowed.');
}
/** Size checked while reading, not after buffering an arbitrary body. */
export async function readCoursesBody(event:H3Event){
 if(getHeader(event,'content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw new CoursesError(415,'Use application/json.');
 const max=256*1024,declared=Number(getHeader(event,'content-length')??0);
 if(declared>max)throw new CoursesError(413,'Request is too large.');
 const parts:Buffer[]=[];let size=0;
 for await(const chunk of event.node.req){const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=b.length;if(size>max)throw new CoursesError(413,'Request is too large.');parts.push(b);}
 try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw new CoursesError(400,'Invalid JSON.');}
}
// Coarse process-local backstop; deployments should also enforce distributed edge limits.
const writes=new Map<string,{start:number;count:number}>();
function throttle(user:string){
 const now=Date.now();for(const [k,v]of writes)if(now-v.start>60000)writes.delete(k);
 let bucket=writes.get(user);if(!bucket){if(writes.size>=10000)throw new CoursesError(429,'Please retry later.');bucket={start:now,count:0};writes.set(user,bucket);}
 if(++bucket.count>60)throw new CoursesError(429,'Too many changes. Please wait a minute.');
}
export function coursesHandler(access:'public'|'user'|'admin',write:boolean,handler:(ctx:{event:H3Event;service:CoursesService;userId:string;body:any})=>unknown){
 return defineEventHandler(async event=>{
  setHeader(event,'cache-control','no-store');setHeader(event,'x-content-type-options','nosniff');
  try{
   const userId=access==='public'?'':await requireCoursesIdentity(event,access==='admin');
   if(write){assertCoursesOrigin(event);throttle(userId);}
   const body=write?await readCoursesBody(event):undefined;
   return await handler({event,service:getCoursesService(),userId,body});
  }catch(error){
   if(error instanceof CoursesError){if(error.statusCode===429)setHeader(event,'retry-after','60');throw createError({statusCode:error.statusCode,statusMessage:error.message,data:{errors:error.fields}});}
   // No database URLs, provider data or request bodies in public errors.
   throw createError({statusCode:500,statusMessage:'Courses request failed.'});
  }
 });
}
