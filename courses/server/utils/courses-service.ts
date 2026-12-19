import { queryCoursesDirectory } from './courses-directory';
import { coursesCanInvite, newCoursesInvitation, signCoursesInvitation, verifyCoursesInvitation } from './courses-invitations';
import type { CoursesRosterEdition } from '../../utils/admin-attendees';
import { buildCoursesAdminTable, type CoursesAdminIndexRow } from "../../utils/admin-catalog";
import { buildCoursesAdminEditionsTable } from '../../utils/admin-editions';
import { applyEnrollment, applyFulfillment, coursesId, coursesOwnedEnrollment, coursesRecord, CoursesError, normalizeCourse, normalizeInstructor, normalizeOffering, projectCourse, projectOffering, updateProgress, type CoursesFulfillmentInput } from '../../utils/courses';
import type { Course, CoursesPage, Instructor, MyEnrollment, Offering, CourseAccess, CourseEnrollment } from '../../utils/types';
import { mutateCoursesOffering, type CoursesRepository } from './courses-repository';
const types={catalog:'courses_course',instructors:'courses_instructor',offerings:'courses_offering'} as const;
export type CoursesCollection=keyof typeof types;
const pageLimit=(value:unknown)=>{const n=value===undefined?20:Number(value);if(!Number.isInteger(n)||n<1||n>50)throw new CoursesError(400,'Limit must be 1–50.');return n;};
const cursor=(value:unknown)=>{if(value===undefined||value==='')return '';if(typeof value!=='string'||value.length>120)throw new CoursesError(400,'Invalid cursor.');return coursesId(value);};
export const coursesExpectedRevision=(body:unknown)=>{const r=coursesRecord(body);if(typeof r._rev!=='string'||!/^\d+-[a-zA-Z0-9]+$/.test(r._rev))throw new CoursesError(409,'Reload this record before saving.');return r._rev;};
const publicEnrollment=(e:CourseEnrollment)=>{const {emailVersion,emailDeliveredVersion,invitation,...safe}=e;return {...safe,reference:'',reason:'',updatedBy:''};};
export function createCoursesService(repo:CoursesRepository, clock=()=>new Date().toISOString(), notify?:(offering:Offering)=>Promise<void>, invitationSecret = '') {
 const get=async<T extends Course|Offering|Instructor>(collection:CoursesCollection,id:string)=>{const doc=await repo.get<T>(types[collection],coursesId(id));if(!doc)throw new CoursesError(404,'Record not found.');return doc;};
 const deliver=async(o:Offering)=>{try{await notify?.(o);}catch{/* Durable pending versions remain available for retry. */}};
 const instructors=async(c:Course)=> (await Promise.all(c.instructorIds.map(id=>repo.get<Instructor>(types.instructors,id)))).filter((v):v is Instructor=>!!v);
 const offeringPage=async(courseId:string,after='',limit=50)=>repo.query<Offering>('offerings_by_course',{startkey:[courseId,after],endkey:[courseId,{}],...(after?{skip:1}:{}),limit});
 const prepareInvitation=async(id:string,enrollmentId:string,userId:string,renew=false,expectedEmailVersion?:number)=>{
   // Fail before mutating when configuration is missing.
   signCoursesInvitation(id,enrollmentId,{nonce:'check',expiresAt:clock()},invitationSecret);
   const next=await mutateCoursesOffering<Offering>(repo,types.offerings,coursesId(id),o=>{
    const e=o.enrollments.find(e=>e.id===coursesId(enrollmentId)&&e.userId===userId);
    if(!e)throw new CoursesError(404,'Enrollment not found.');
    if(expectedEmailVersion!==undefined&&(e.emailVersion??0)!==expectedEmailVersion)throw new CoursesError(409,'Enrollment notification changed.');
    if(o.status==='cancelled'||!coursesCanInvite(e))throw new CoursesError(409,'Only confirmed gifts or guests with an email can be invited.');
    if(e.recipientUserId)throw new CoursesError(409,'This participant already has account access.');
    if(!renew&&e.invitation&&e.invitation.expiresAt>clock())return o;
    const invitation=newCoursesInvitation(clock());
    return {...o,updatedAt:clock(),enrollments:o.enrollments.map(v=>v.id===e.id?{...v,invitation}:v)};
   });
   const e=next.enrollments.find(e=>e.id===enrollmentId)!;
   return {token:signCoursesInvitation(id,enrollmentId,e.invitation!,invitationSecret),expiresAt:e.invitation!.expiresAt,invitationId:e.invitation!.nonce};
 };
 return {
  get,
  prepareInvitation,
  async invite(id:string,enrollmentId:string,userId:string,renew=false){
   const invitation=await prepareInvitation(id,enrollmentId,userId,renew);
   // A new version permits an explicitly renewed invitation to enter the retry queue.
   const next=await mutateCoursesOffering<Offering>(repo,types.offerings,id,o=>({...o,enrollments:o.enrollments.map(e=>e.id===enrollmentId?{...e,emailVersion:(e.emailVersion??0)+1}:e)}));
   await deliver(next);
   return {token:invitation.token,expiresAt:invitation.expiresAt};
  },
  async claim(token:unknown,userId:string){
   const value=verifyCoursesInvitation(token,invitationSecret);
   const next=await mutateCoursesOffering<Offering>(repo,types.offerings,value.offeringId,o=>{
    const e=o.enrollments.find(e=>e.id===value.enrollmentId),invitation=e?.invitation;
    if(!e||!invitation||invitation.nonce!==value.nonce||invitation.expiresAt!==value.expiresAt||o.status==='cancelled'||!coursesCanInvite(e))throw new CoursesError(410,'Invitation is no longer available.');
    if(e.userId===userId)throw new CoursesError(409,'Sign in with the recipient account, not the organizer account.');
    if(invitation.claimedBy===userId&&e.recipientUserId===userId)return o;
    if(e.recipientUserId||invitation.claimedBy)throw new CoursesError(409,'Invitation has already been claimed.');
    if(invitation.expiresAt<=clock())throw new CoursesError(410,'Invitation has expired. Ask the organizer for a new invitation.');
    return {...o,updatedAt:clock(),enrollments:o.enrollments.map(v=>v.id===e.id?{...v,recipientUserId:userId,invitation:{...invitation,claimedBy:userId,claimedAt:clock()},updatedAt:clock(),updatedBy:userId}:v)};
   });
   return {offeringId:next.id,enrollmentId:value.enrollmentId};
  },
  async pendingEmails(after=''){const rows=await repo.query<{id:string}>('pending_notifications',{limit:20,...(after?{startkey:after,skip:1}:{})});return rows.map(r=>r.doc.id);},
  async retryNotifications(id:string){await deliver(await get<Offering>('offerings',id));return {ok:true};},
  async acknowledgeEmail(id:string,enrollmentId:string,version:number){
   return mutateCoursesOffering<Offering>(repo,types.offerings,id,o=>({...o,enrollments:o.enrollments.map(e=>e.id===enrollmentId?{...e,emailDeliveredVersion:Math.max(e.emailDeliveredVersion??0,version)}:e)}));
  },
  async attendeeDirectory(query:Record<string,unknown>){
   return queryCoursesDirectory(repo,query);
  },
  async adminTable(query:Record<string,unknown>){
   const rows=await repo.query<CoursesAdminIndexRow>('admin_overview',{limit:10001});
   if(rows.length>10000)throw new CoursesError(503,'Catalog exceeds the overview limit; an indexed search service is required.');
   return buildCoursesAdminTable(rows.map(row=>row.doc),query,clock());
  },
  async adminEditionsTable(query:Record<string,unknown>){
   const rows=await repo.query<CoursesAdminIndexRow>('admin_overview',{limit:10001});
   if(rows.length>10000)throw new CoursesError(503,'Catalog exceeds the overview limit; an indexed search service is required.');
   return buildCoursesAdminEditionsTable(rows.map(row=>row.doc),query,clock());
  },
  async rosterEditions(courseId:string,query:Record<string,unknown>){
   await get<Course>('catalog',courseId);
   const limit=pageLimit(query.limit),after=cursor(query.cursor);
   const rows=await repo.query<CoursesRosterEdition>('roster_editions',{startkey:[courseId,after],endkey:[courseId,{}],...(after?{skip:1}:{}),limit:limit+1});
   return {items:rows.slice(0,limit).map(r=>r.doc),nextCursor:rows.length>limit?rows[limit-1].doc.id:null};
  },
  async list(collection:CoursesCollection,query:Record<string,unknown>):Promise<CoursesPage<any>>{
   const limit=pageLimit(query.limit),after=cursor(query.cursor);
   const rows=collection==='offerings'&&query.courseId?await offeringPage(coursesId(query.courseId),after,limit+1):await repo.query<any>('by_type',{startkey:[types[collection],after],endkey:[types[collection],{}],...(after?{skip:1}:{}),limit:limit+1});
   return {items:rows.slice(0,limit).map(r=>r.doc),nextCursor:rows.length>limit?rows[limit-1].doc.id:null};
  },
  async save(collection:CoursesCollection,body:unknown,id?:string){
   const previous=id?await get<any>(collection,id):null;
   if(previous&&coursesExpectedRevision(body)!==previous._rev)throw new CoursesError(409,'This record changed. Reload before saving.');
   const doc=collection==='catalog'?normalizeCourse(body,previous,clock()):collection==='instructors'?normalizeInstructor(body,previous,clock()):normalizeOffering(body,previous,clock());
   if(collection==='catalog')for(const instructorId of (doc as Course).instructorIds)await get('instructors',instructorId);
   if(collection==='offerings')await get('catalog',(doc as Offering).courseId);
   return repo.save(doc);
  },
  async catalog(query:Record<string,unknown>){
   const limit=pageLimit(query.limit),after=cursor(query.cursor);
   if(query.search!==undefined&&(typeof query.search!=='string'||query.search.length>100))throw new CoursesError(400,'Search is too long.');
   if(query.category!==undefined&&(typeof query.category!=='string'||query.category.length>100))throw new CoursesError(400,'Invalid category.');
   const search=String(query.search??'').trim().toLocaleLowerCase(),category=String(query.category??'');
   // Bounded index scan; cursor advances even when a filtered page has no matches.
   const rows=await repo.query<Course>('public_catalog',{startkey:after,...(after?{skip:1}:{}),limit:201});
   const items=[];let used=0;
   for(const row of rows.slice(0,200)){
    used++;const c=row.doc;if(category&&c.category!==category)continue;
    if(search&&!`${c.title} ${c.summary}`.toLocaleLowerCase().includes(search))continue;
    items.push(projectCourse(c,await instructors(c)));if(items.length===limit)break;
   }
   return {items,nextCursor:used<rows.length?rows[used-1].doc.id:null};
  },
  async publicInstructors(query:Record<string,unknown>){
   const limit=pageLimit(query.limit),after=cursor(query.cursor);
   const rows=await repo.query<Instructor>('public_instructors',{startkey:after,...(after?{skip:1}:{}),limit:limit+1});
   return {items:rows.slice(0,limit).map(({doc:i})=>({id:i.id,name:i.name,biography:i.biography,image:i.image})),nextCursor:rows.length>limit?rows[limit-1].doc.id:null};
  },
  async detail(slug:string){
   const c=await get<Course>('catalog',slug);if(c.status!=='published')throw new CoursesError(404,'Course not found.');
   const rows=await offeringPage(c.id,'',201);
   // The public detail is deliberately bounded; additional history stays in admin.
   return {course:projectCourse(c,await instructors(c)),offerings:rows.filter(r=>r.doc.status!=='draft').slice(0,200).map(r=>projectOffering(r.doc))};
  },
  async my(userId:string,query:Record<string,unknown>){
   const limit=pageLimit(query.limit),after=cursor(query.cursor);
   const rows=await repo.query<Offering>('enrollments_by_user',{startkey:[userId,after],endkey:[userId,{}],...(after?{skip:1}:{}),limit:limit+1});
   const items:MyEnrollment[]=[];
   for(const {doc:o} of rows.slice(0,limit)){
    const c=await get<Course>('catalog',o.courseId);
    for(const e of o.enrollments.filter(e=>e.userId===userId||e.recipientUserId===userId))items.push({offeringId:o.id,offeringTitle:o.title,courseId:c.id,courseTitle:c.title,courseSlug:c.slug,enrollment:publicEnrollment(e),canInvite:e.userId===userId&&coursesCanInvite(e)&&!e.recipientUserId&&o.status!=='cancelled'});
   }
   return {items,nextCursor:rows.length>limit?rows[limit-1].doc.id:null};
  },
  async access(id:string,userId:string,enrollmentId?:string):Promise<CourseAccess>{
   const o=await get<Offering>('offerings',id),e=coursesOwnedEnrollment(o,userId,enrollmentId),c=await get<Course>('catalog',o.courseId);
   return {course:projectCourse(c,await instructors(c)),offering:projectOffering(o),enrollment:publicEnrollment(e),lessons:c.lessons.filter(l=>l.published),sessions:o.sessions};
  },
  async request(id:string,body:unknown,userId:string){
   const r=coursesRecord(body);
   if(Object.keys(r).some(k=>!['attendeeName','guardianConfirmed','attendees','bookingId','participation','attendeeEmail','giftMessage'].includes(k)))throw new CoursesError(422,'Unexpected enrollment field.');
   const entries=r.attendees===undefined?[r]:r.attendees;
   if(!Array.isArray(entries)||entries.length<1||entries.length>5)throw new CoursesError(422,'Choose between one and five attendees.');
   if(entries.some(e=>!e||typeof e!=='object'||(r.attendees!==undefined&&Object.keys(e).some(k=>!['attendeeName','guardianConfirmed','participation','attendeeEmail','giftMessage'].includes(k)))))throw new CoursesError(422,'Invalid attendee fields.');
   const bookingId=r.bookingId===undefined?undefined:coursesId(r.bookingId);
   const o=await get<Offering>('offerings',id),c=await get<Course>('catalog',o.courseId);
   if(c.status!=='published')throw new CoursesError(404,'Course not found.');
   if(c.audience==='children'&&entries.some(e=>e.guardianConfirmed!==true))throw new CoursesError(422,'A guardian must confirm each attendee.',{guardianConfirmed:'Confirm your relationship to each attendee.'});
   const next=await mutateCoursesOffering<Offering>(repo,types.offerings,id,current=>{
    if(bookingId&&current.enrollments.some(e=>e.userId===userId&&e.bookingId===bookingId))return current;
    let next=current;
    for(const entry of entries){
     const duplicate=next.enrollments.find(e=>e.userId===userId&&e.attendeeName.toLocaleLowerCase()===String(entry.attendeeName??'').trim().toLocaleLowerCase());
     if(duplicate){if(entries.length===1&&!bookingId)return current;throw new CoursesError(409,'An attendee already has an enrollment. Manage the existing record.');}
     if(next.enrollments.filter(e=>e.userId===userId&&!['cancelled','revoked'].includes(e.status)).length>=5)throw new CoursesError(429,'Contact the administrator for more than five attendees.');
     next=applyEnrollment(next,{...entry,userId,bookingId},'request',userId,clock());
     if(current.registrationMode==='free'&&c.audience==='adults'){
      const e=next.enrollments[next.enrollments.length-1];
      next=applyEnrollment(next,{id:e.id,status:'active',reason:'Free registration'},'admin',userId,clock());
     }
    }
    return next;
   });
   await deliver(next);
   const enrollments=next.enrollments.filter(e=>e.userId===userId&&(bookingId?e.bookingId===bookingId:entries.some(v=>String(v.attendeeName??'').trim().toLocaleLowerCase()===e.attendeeName.toLocaleLowerCase()))).map(publicEnrollment);
   return {enrollment:enrollments[0],enrollments};
  },
  async adminEnrollment(id:string,body:unknown,actor:string,enrollmentId?:string){
   const r=coursesRecord(body),revision=coursesExpectedRevision(body);
   const before=await get<Offering>('offerings',id), course=await get<Course>('catalog',before.courseId);
   const existing=enrollmentId?before.enrollments.find(e=>e.id===enrollmentId):undefined;
   if(course.audience==='children'&&['held','active'].includes(r.status??existing?.status)&&!(r.guardianConfirmed===undefined?existing?.guardianConfirmed:r.guardianConfirmed===true))throw new CoursesError(422,'Verify the guardian before confirming enrollment.',{guardianConfirmed:'Guardian confirmation is required.'});
   if(existing&&before.bookings?.find(b=>b.id===existing.bookingId)?.payment.state==='pending')throw new CoursesError(409,'Payment is pending. Wait for confirmation before changing this enrollment.');
   const offering=await mutateCoursesOffering<Offering>(repo,types.offerings,id,o=>applyEnrollment(o,{...r,id:enrollmentId},'admin',actor,clock()),revision);
   await deliver(offering);
   const savedId=enrollmentId??offering.enrollments.find(e=>!before.enrollments.some(old=>old.id===e.id))?.id;
   const latest=await get<Offering>('offerings',id);
   return {offering:latest,enrollment:latest.enrollments.find(e=>e.id===savedId)};
  },
  async progress(id:string,userId:string,enrollmentId:string|undefined,body:unknown){
   const r=coursesRecord(body);if(typeof r.completed!=='boolean')throw new CoursesError(422,'Completed must be a boolean.');
   const o=await get<Offering>('offerings',id),c=await get<Course>('catalog',o.courseId);
   const next=await mutateCoursesOffering<Offering>(repo,types.offerings,id,current=>updateProgress(current,c,userId,enrollmentId,coursesId(r.lessonId),r.completed,clock()));
   return {enrollment:publicEnrollment(coursesOwnedEnrollment(next,userId,enrollmentId))};
  },
  async cancel(id:string,userId:string,enrollmentId?:string){
   const next=await mutateCoursesOffering<Offering>(repo,types.offerings,id,o=>{
    const e=coursesOwnedEnrollment(o,userId,enrollmentId,false);if(e.status==='cancelled')return o;
    if(e.status!=='requested')throw new CoursesError(409,'Contact the administrator to cancel a confirmed enrollment.');
    return {...o,updatedAt:clock(),enrollments:o.enrollments.map(v=>v.id===e.id?{...v,status:'cancelled',emailVersion:(v.emailVersion??0)+1,updatedAt:clock(),updatedBy:userId}:v)};
   });
   await deliver(next);
   return {enrollment:publicEnrollment(coursesOwnedEnrollment(next,userId,enrollmentId,false))};
  },
  /** One CAS for the whole paid booking: never leave a partially reserved group. */
  async fulfillGroup(id:string,productId:string,inputs:CoursesFulfillmentInput[]){
   if(!inputs.length||inputs.length>5)throw new CoursesError(422,'One to five attendees required.');
   const offering=await get<Offering>('offerings',id),course=await get<Course>('catalog',offering.courseId);
   if(inputs.some(i=>i.action==='hold')&&course.status!=='published')throw new CoursesError(409,'Course unavailable.');
   if(course.audience==='children'&&inputs.some(i=>['hold','confirm'].includes(i.action)&&i.guardianConfirmed!==true))throw new CoursesError(422,'Guardian confirmation required.');
   const updated=await mutateCoursesOffering<Offering>(repo,types.offerings,coursesId(id),o=>{
    if(inputs.some(i=>i.action==='hold')&&o.productId!==productId)throw new CoursesError(409,'Course product changed.');
    let next=o;
    for(const input of inputs){
     if(input.action==='hold'&&!next.enrollments.some(e=>e.reference===input.reference)){
      if(!input.enrollmentId&&next.enrollments.some(e=>e.userId===input.userId&&e.attendeeName.toLocaleLowerCase()===input.attendeeName.toLocaleLowerCase()&&!['cancelled','revoked'].includes(e.status)))throw new CoursesError(409,'Attendee already enrolled.');
     }
     next=applyFulfillment(next,input,clock());
    }
    return next;
   });
   await deliver(updated);return updated;
  },
  async fulfill(id:string,input:CoursesFulfillmentInput){
   const offering=await get<Offering>('offerings',id),course=await get<Course>('catalog',offering.courseId);
   if(input.action==='hold'&&course.status!=='published')throw new CoursesError(409,'Course is not available for purchase.');
   if(['hold','confirm'].includes(input.action)&&course.audience==='children'&&input.guardianConfirmed!==true)throw new CoursesError(422,'Verified guardian required.');
   const updated=await mutateCoursesOffering<Offering>(repo,types.offerings,coursesId(id),o=>applyFulfillment(o,input,clock()));
   await deliver(updated);return get<Offering>('offerings',id);
  },
 };
}
