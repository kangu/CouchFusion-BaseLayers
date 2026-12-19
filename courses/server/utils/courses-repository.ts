import { couchDBRequest } from '../../../database/utils/couchdb';
import { CoursesError } from '../../utils/courses';
import type { CoursesRecord } from '../../utils/types';
export interface CoursesRepository {
  get<T extends CoursesRecord>(type: string,id: string): Promise<T|null>;
  save<T extends CoursesRecord>(doc:T):Promise<T>;
  query<T>(view:string,params:Record<string,unknown>):Promise<Array<{id:string;key:any;doc:T}>>;
}
export const coursesDesign = {
  _id:'_design/courses',language:'javascript',views:{
    admin_overview:{map:"function(d){var v;if(d.type==='courses_course')v={kind:'course',id:d.id,slug:d.slug,title:d.title,category:d.category,status:d.status,audience:d.audience,instructorIds:d.instructorIds||[],lessonCount:(d.lessons||[]).length,updatedAt:d.updatedAt};else if(d.type==='courses_instructor')v={kind:'instructor',id:d.id,name:d.name};else if(d.type==='courses_offering')v={kind:'offering',id:d.id,courseId:d.courseId,title:d.title,status:d.status,mode:d.mode,timezone:d.timezone,capacity:d.capacity,sessions:(d.sessions||[]).map(function(s){return {startsAt:s.startsAt,endsAt:s.endsAt};}),counts:(d.enrollments||[]).reduce(function(c,e){if(Object.prototype.hasOwnProperty.call(c,e.status))c[e.status]++;return c;},{active:0,held:0,requested:0,cancelled:0,revoked:0})};if(v)emit(d.id,v);}"},
    attendee_sorted:{reduce:'_count',map:"function(d){if(d.type!=='courses_offering')return;var bookings=Object.create(null);(d.bookings||[]).forEach(function(b){bookings[b.id]=b;});(d.enrollments||[]).forEach(function(e){var b=bookings[e.bookingId],v={id:e.id,courseId:d.courseId,offeringId:d.id,offeringTitle:d.title,offeringStatus:d.status,attendeeName:e.attendeeName,attendeeEmail:e.attendeeEmail||'',userId:e.userId,organizerName:b?b.organizer.name:'',organizerEmail:b?b.organizer.email:'',bookingId:e.bookingId||'',paymentState:b?b.payment.state:'unpaid',status:e.status,participation:e.participation||'self',createdAt:e.createdAt,updatedAt:e.updatedAt};[['all',''],['course',d.courseId],['offering',d.id]].forEach(function(scope){['',e.status].forEach(function(status){['',e.participation||'self'].forEach(function(kind){[['name',e.attendeeName.toLowerCase().replace(/[ăâ]/g,'a').replace(/î/g,'i').replace(/[șş]/g,'s').replace(/[țţ]/g,'t')],['created',e.createdAt],['updated',e.updatedAt]].forEach(function(sort){emit(scope.concat([status,kind,sort[0],sort[1],d.id,e.id]),v);});});});});});}"},
    edition_labels:{map:"function(d){if(d.type==='courses_offering')emit(d.id,{id:d.id,courseId:d.courseId,title:d.title});}"},
    course_labels:{map:"function(d){if(d.type==='courses_course')emit(d.id,{id:d.id,title:d.title});}"},
    pending_notifications:{map:"function(d){if(d.type==='courses_offering'&&!d.testFixture&&(d.enrollments||[]).some(function(e){return (e.emailVersion||0)>(e.emailDeliveredVersion||0);}))emit(d.id,{id:d.id});}"},
    roster_editions:{map:"function(d){if(d.type!=='courses_offering')return;var c={active:0,held:0,requested:0,cancelled:0,revoked:0};(d.enrollments||[]).forEach(function(e){if(Object.prototype.hasOwnProperty.call(c,e.status))c[e.status]++;});emit([d.courseId,d.id],{id:d.id,title:d.title,status:d.status,_rev:d._rev,capacity:d.capacity,counts:c});}"},
    by_type:{map:"function(d){if(d.type&&d.type.indexOf('courses_')===0)emit([d.type,d.id],null);}"},
    public_catalog:{map:"function(d){if(d.type==='courses_course'&&d.status==='published')emit(d.id,null);}"},
    public_instructors:{map:"function(d){if(d.type==='courses_instructor'&&d.status==='published')emit(d.id,null);}"},
    offerings_by_course:{map:"function(d){if(d.type==='courses_offering')emit([d.courseId,d.id],null);}"},
    enrollments_by_user:{map:"function(d){if(d.type==='courses_offering'&&d.enrollments){var seen={};d.enrollments.forEach(function(e){[e.userId,e.recipientUserId].forEach(function(user){if(user&&!Object.prototype.hasOwnProperty.call(seen,user)){emit([user,d.id],null);Object.defineProperty(seen,user,{value:true,enumerable:true});}});});}}"},
  },
};
export function createCoursesRepository(options:{baseUrl:string;prefix:string;adminAuth?:string}):CoursesRepository {
  if(!/^[a-z][a-z0-9_-]*$/.test(options.prefix)) throw new CoursesError(503,'Invalid courses database prefix.');
  const db=`${options.prefix}-courses`, base=`${options.baseUrl.replace(/\/$/,'')}/${encodeURIComponent(db)}`;
  const config={baseUrl:options.baseUrl,adminAuth:options.adminAuth};
  const request=async(path:string,init:RequestInit={})=>{
    try {return await couchDBRequest(base+path,{...init,signal:AbortSignal.timeout(10000)},config);} catch {throw new CoursesError(503,'Courses storage unavailable.');}
  };
  let ready:Promise<void>|undefined;
  const ensure=()=>ready??=(async()=>{
    const create=await request('',{method:'PUT'});
    if(!create.ok&&create.status!==412) throw new CoursesError(503,'Courses storage unavailable.');
    // Private documents: no direct access even for ordinary authenticated CouchDB users.
    const security=await request('/_security',{method:'PUT',body:JSON.stringify({admins:{names:[],roles:['_admin']},members:{names:[],roles:['_admin']}})});
    if(!security.ok) throw new CoursesError(503,'Cannot protect courses storage.');
    for(let attempt=0;attempt<3;attempt++) {
      const old=await request('/_design/courses');
      if(!old.ok&&old.status!==404) throw new CoursesError(503,'Courses storage unavailable.');
      const doc=old.ok?await old.json():null;
      if(doc&&JSON.stringify(doc.views)===JSON.stringify(coursesDesign.views)) return;
      const res=await request('/_design/courses',{method:'PUT',body:JSON.stringify({...coursesDesign,...(doc?{_rev:doc._rev}:{})})});
      if(res.ok)return;if(res.status!==409)break;
    }
    throw new CoursesError(503,'Cannot initialize courses indexes.');
  })().catch(error=>{ready=undefined;throw error;});
  return {
    async get<T extends CoursesRecord>(type:string,id:string):Promise<T|null>{
      await ensure(); const res=await request('/'+encodeURIComponent(`${type}:${id}`));
      if(res.status===404)return null;if(!res.ok)throw new CoursesError(503,'Courses storage unavailable.');
      const doc=await res.json();return doc.type===type?doc:null;
    },
    async save<T extends CoursesRecord>(doc:T):Promise<T>{
      await ensure();const res=await request('/'+encodeURIComponent(doc._id),{method:'PUT',body:JSON.stringify(doc)});
      if(res.status===409)throw new CoursesError(409,'This record changed. Reload before saving.');
      if(!res.ok)throw new CoursesError(503,'Courses storage unavailable.');
      const result=await res.json();return {...doc,_rev:result.rev};
    },
    async query<T>(view:string,params:Record<string,unknown>){
      await ensure();if(!(view in coursesDesign.views))throw new CoursesError(400,'Invalid index.');
      const q=new URLSearchParams();for(const [k,v] of Object.entries({...params,include_docs:!['admin_overview','roster_editions','pending_notifications','course_labels','attendee_sorted','edition_labels'].includes(view)}))q.set(k,JSON.stringify(v));
      const res=await request(`/_design/courses/_view/${view}?${q}`);
      if(!res.ok)throw new CoursesError(503,'Courses index unavailable.');
      const rows=(await res.json()).rows;
      return (['admin_overview','roster_editions','pending_notifications','course_labels','attendee_sorted','edition_labels'].includes(view)?rows.map((row:any)=>({id:row.id,key:row.key,doc:row.value})):rows) as Array<{id:string;key:any;doc:T}>;
    },
  };
}
/** Retry a pure offering mutation. All seat occupancy changes happen in the same CAS write. */
export async function mutateCoursesOffering<T extends CoursesRecord>(repo:CoursesRepository,type:string,id:string,mutate:(current:T)=>T,expectedRev?:string):Promise<T>{
  for(let attempt=0;attempt<6;attempt++){
    const current=await repo.get<T>(type,id);if(!current)throw new CoursesError(404,'Record not found.');
    if(expectedRev&&current._rev!==expectedRev)throw new CoursesError(409,'This record changed. Reload before saving.');
    const next=mutate(current);if(next===current)return current;
    try{return await repo.save(next);}catch(error){if(!(error instanceof CoursesError)||error.statusCode!==409||expectedRev||attempt===5)throw error;}
  }
  throw new CoursesError(409,'Please retry.');
}
