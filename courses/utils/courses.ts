import { sanitizeCoursesRichText } from "./rich-text";
import type { Course, CourseEnrollment, CourseLesson, CourseSession, CoursesErrors, CoursesRecord, Instructor, Offering, PublicCourse, PublicOffering } from './types';
export class CoursesError extends Error {
  constructor(public statusCode: number, message: string, public fields: CoursesErrors = {}) { super(message); }
}
export const coursesRecord = (v: unknown): Record<string, any> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new CoursesError(422, 'Expected an object.');
  return v as Record<string, any>;
};
const invalid = (field: string, message: string): never => { throw new CoursesError(422, message, { [field]: message }); };
const text = (v: unknown, field: string, max = 300, required = false) => {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string' || v.length > max) return invalid(field, `Use text of at most ${max} characters.`);
  if (required && !v.trim()) return invalid(field, 'This field is required.');
  return v.trim();
};
export const coursesId = (v: unknown) => {
  const id = text(v, 'id', 120, true);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id)) return invalid('id', 'Invalid identifier.');
  return id;
};
const choice = <T extends string>(v: unknown, values: readonly T[], fallback: T, path: string): T => {
  if (v === undefined) return fallback;
  if (!values.includes(v as T)) return invalid(path, 'Choose a supported value.');
  return v as T;
};
const url = (v: unknown, path: string) => {
  const value = text(v,path,2000);
  if (!value) return '';
  try { const u = new URL(value); if (u.protocol === 'https:' && !u.username && !u.password) return u.href; } catch {}
  return invalid(path,'Use a full HTTPS URL.');
};
const list = (v: unknown, path: string, max: number): any[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) return invalid(path, `Use at most ${max} entries.`);
  return v;
};
const timestamp = (v: unknown, path: string, optional = false) => {
  if (optional && !v) return '';
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(v) || !Number.isFinite(Date.parse(v))) return invalid(path, 'Use an ISO date and time with a timezone offset.');
  return new Date(v).toISOString();
};
const base = (type: string, id: string, previous: CoursesRecord | null, now: string) => ({ _id: previous?._id ?? `${type}:${id}`, ...(previous?._rev ? {_rev:previous._rev} : {}), id: previous?.id ?? id, type, createdAt: previous?.createdAt ?? now, updatedAt: now });
const slugify = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100);
function distinct(ids: string[], path: string) { if (new Set(ids).size !== ids.length) invalid(path,'Identifiers must be unique.'); }
export function normalizeInstructor(input: unknown, previous: Instructor | null = null, now = new Date().toISOString()): Instructor {
  const r=coursesRecord(input);
  return {...base('courses_instructor',previous?.id ?? crypto.randomUUID(),previous,now),type:'courses_instructor',name:text(r.name,'name',200,true), biography:sanitizeCoursesRichText(text(r.biography,'biography',10000)), image:url(r.image,'image'), status:choice(r.status,['draft','published','archived'],'draft','status')};
}
export function normalizeCourse(input: unknown, previous: Course | null = null, now = new Date().toISOString()): Course {
  const r=coursesRecord(input), title=text(r.title,'title',200,true);
  const slug=previous?.slug ?? slugify(text(r.slug,'slug',100) || title);
  if (!slug) invalid('slug','Provide a slug using letters or numbers.');
  if (previous && r.slug !== undefined && r.slug !== previous.slug) invalid('slug','The public slug is permanent.');
  const instructorIds=list(r.instructorIds,'instructorIds',20).map(coursesId); distinct(instructorIds,'instructorIds');
  const lessons: CourseLesson[]=list(r.lessons,'lessons',100).map((v,i)=>{
    const l=coursesRecord(v); return {id:l.id ? coursesId(l.id):crypto.randomUUID(), title:text(l.title,`lessons.${i}.title`,200,true),content:sanitizeCoursesRichText(text(l.content,`lessons.${i}.content`,30000)),published:l.published===true};
  }); distinct(lessons.map(l=>l.id),'lessons');
  return {...base('courses_course',slug,previous,now),type:'courses_course',slug,title,summary:sanitizeCoursesRichText(text(r.summary,'summary',1000)),description:sanitizeCoursesRichText(text(r.description,'description',30000)),image:url(r.image,'image'),category:text(r.category,'category',100),audience:choice(r.audience,['adults','children'],'adults','audience'),status:choice(r.status,['draft','published','archived'],'draft','status'),instructorIds,lessons,sourceUrl:url(r.sourceUrl,'sourceUrl')};
}
export const coursesOccupiedSeats = (o: Offering) => o.enrollments.filter(e=>e.status==='held'||e.status==='active').length;
export function normalizeOffering(input: unknown, previous: Offering | null = null, now = new Date().toISOString()): Offering {
  const r=coursesRecord(input);
  if (!Number.isInteger(r.capacity) || r.capacity < 1 || r.capacity > 2000) invalid('capacity','Capacity must be a whole number from 1 to 2000.');
  const timezone=text(r.timezone ?? 'Europe/Bucharest','timezone',80,true);
  try {new Intl.DateTimeFormat('en',{timeZone:timezone});} catch {invalid('timezone','Choose a valid IANA timezone.');}
  const sessions: CourseSession[]=list(r.sessions,'sessions',100).map((v,i)=>{
    const s=coursesRecord(v), startsAt=timestamp(s.startsAt,`sessions.${i}.startsAt`),endsAt=timestamp(s.endsAt,`sessions.${i}.endsAt`);
    if (startsAt>=endsAt) invalid(`sessions.${i}.endsAt`,'End must be after start.');
    return {id:s.id?coursesId(s.id):crypto.randomUUID(),title:text(s.title,`sessions.${i}.title`,200,true),startsAt,endsAt,meetingUrl:url(s.meetingUrl,`sessions.${i}.meetingUrl`),location:text(s.location,`sessions.${i}.location`,500)};
  }).sort((a,b)=>a.startsAt.localeCompare(b.startsAt));
  distinct(sessions.map(s=>s.id),'sessions');
  for(let i=1;i<sessions.length;i++) if(sessions[i].startsAt<sessions[i-1].endsAt) invalid('sessions','Sessions cannot overlap.');
  const status=choice(r.status,['draft','open','closed','cancelled'],'draft','status');
  if(status==='open'&&!sessions.length) invalid('sessions','Add a session before opening registration.');
  const courseId=coursesId(r.courseId);
  if(previous && courseId!==previous.courseId) invalid('courseId','An offering cannot move to another course.');
  if(previous && r.capacity<coursesOccupiedSeats(previous)) invalid('capacity','Capacity cannot be below occupied seats.');
  const registrationClosesAt=timestamp(r.registrationClosesAt,'registrationClosesAt',true);
  if(registrationClosesAt && sessions[0] && registrationClosesAt>sessions[0].startsAt) invalid('registrationClosesAt','Registration must close before the first session.');
  const productId=r.productId?coursesId(r.productId):'';
  const registrationMode=choice(r.registrationMode,['request','free'],'request','registrationMode');
  if(productId&&registrationMode==='free') invalid('registrationMode','A commercial product cannot use free registration.');
  return {...base('courses_offering',previous?.id??crypto.randomUUID(),previous,now),type:'courses_offering',...(previous?.testFixture?{testFixture:previous.testFixture}:{}),courseId,title:text(r.title,'title',200,true),status,mode:choice(r.mode,['online','in-person'],'online','mode'),timezone,capacity:r.capacity,registrationClosesAt,sessions,productId,registrationMode,bookings:previous?.bookings??[],enrollments:previous?.enrollments??[],fulfillmentVersions:previous?.fulfillmentVersions??{}};
}
export function projectCourse(c: Course, instructors: Instructor[]): PublicCourse {
  return {id:c.id,slug:c.slug,title:c.title,summary:c.summary,description:c.description,image:c.image,category:c.category,audience:c.audience,instructors:instructors.filter(i=>c.instructorIds.includes(i.id)&&i.status==='published').map(i=>({id:i.id,name:i.name,biography:i.biography,image:i.image})),lessons:c.lessons.filter(l=>l.published).map(l=>({id:l.id,title:l.title}))};
}
export function projectOffering(o: Offering): PublicOffering {
  return {id:o.id,courseId:o.courseId,title:o.title,status:o.status,mode:o.mode,timezone:o.timezone,capacity:o.capacity,availableSeats:Math.max(0,o.capacity-coursesOccupiedSeats(o)),registrationClosesAt:o.registrationClosesAt,registrationMode:o.registrationMode,productId:o.productId,sessions:o.sessions.map(({meetingUrl,...s})=>s)};
}
export function coursesRegistrationOpen(o: Offering, now: string) {
  return o.status==='open' && (!o.registrationClosesAt || o.registrationClosesAt>now) && !!o.sessions[0] && o.sessions[0].startsAt>now;
}
export function applyEnrollment(o: Offering, input: unknown, mode:'request'|'admin', actor: string, now = new Date().toISOString(), paymentReference?:string): Offering {
  const r=coursesRecord(input);
  const existing=r.id?o.enrollments.find(e=>e.id===r.id):undefined;
  if(r.id&&!existing) throw new CoursesError(404,'Enrollment not found.');
  const userId=existing?.userId ?? text(r.userId,'userId',200,mode!=='admin');
  const requestedBooking=o.bookings?.find(b=>b.id===r.bookingId);
  const organizerName=text(r.organizerName||requestedBooking?.organizer.name,'organizerName',200),organizerEmail=text(r.organizerEmail||requestedBooking?.organizer.email,'organizerEmail',254);
  if(organizerEmail&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(organizerEmail))invalid('organizerEmail','Valid email required.');
  if(!userId&&!existing&&(!organizerName||!organizerEmail))invalid('organizerEmail','Provide an organizer name and email, or select an account.');
  const attendeeName=existing&&!(mode==='admin'&&r.attendeeName!==undefined)?existing.attendeeName:text(r.attendeeName,'attendeeName',200,true);
  const duplicate=o.enrollments.find(e=>e.id!==existing?.id&&e.userId===userId&&(!!userId||e.bookingId===r.bookingId)&&e.attendeeName.toLocaleLowerCase()===attendeeName.toLocaleLowerCase());
  if(duplicate && !(mode==='admin' && r.reference && duplicate.reference && r.reference!==duplicate.reference)) {
    if(mode==='request') return o;
    throw new CoursesError(409,'This attendee already has a record. Update that enrollment.');
  }
  if(!existing&&o.enrollments.length>=2000) throw new CoursesError(409,'Enrollment history limit reached. Create a new offering.');
  const status=mode==='request'?'requested':choice(r.status,['requested','held','active','cancelled','revoked'],existing?.status??'requested','status');
  if(mode==='request'&&!coursesRegistrationOpen(o,now)) throw new CoursesError(409,'Registration is closed.');
  const takesSeat=status==='active'||status==='held';
  if(takesSeat && o.status==='cancelled') throw new CoursesError(409,'The offering was cancelled.');
  if(takesSeat && existing?.status!=='active' && existing?.status!=='held' && coursesOccupiedSeats(o)>=o.capacity) throw new CoursesError(409,'No seats left.');
  const reason=mode==='admin'?text(r.reason,'reason',1000,true):'';
  const participation=(mode==='admin'&&r.participation!==undefined?undefined:existing?.participation)??choice(r.participation,['self','gift','guest'],'self','participation');
  let attendeeEmail=(mode==='admin'&&r.attendeeEmail!==undefined?undefined:existing?.attendeeEmail)??text(r.attendeeEmail,'attendeeEmail',254);
  if(!userId&&!attendeeEmail&&participation==='self')attendeeEmail=organizerEmail;
  if(attendeeEmail&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(attendeeEmail))invalid('attendeeEmail','Valid email required.');
  if(participation==='gift'&&!attendeeEmail)invalid('attendeeEmail','Gift recipient email required.');
  const giftMessage=(mode==='admin'&&r.giftMessage!==undefined?undefined:existing?.giftMessage)??text(r.giftMessage,'giftMessage',1000);
  const emailVersion=(existing?.emailVersion??0)+(existing&&existing.status===status&&existing.attendeeName===attendeeName&&(existing.attendeeEmail??'')===attendeeEmail&&(existing.participation??'self')===participation&&(existing.giftMessage??'')===giftMessage?0:1);
  const enrollment:CourseEnrollment={emailVersion,emailDeliveredVersion:existing?.emailDeliveredVersion??0,participation,attendeeEmail,giftMessage,bookingId:existing?.bookingId??(r.bookingId?text(r.bookingId,'bookingId',120):crypto.randomUUID()),id:existing?.id??crypto.randomUUID(),userId,attendeeName,guardianConfirmed:mode==='admin'&&r.guardianConfirmed!==undefined?r.guardianConfirmed===true:existing?.guardianConfirmed??r.guardianConfirmed===true,status,source:existing?.source??(mode==='admin'?'manual':'request'),reference:existing?.reference??text(r.reference,'reference',200),reason,createdAt:existing?.createdAt??now,updatedAt:now,updatedBy:actor,completedLessonIds:existing?.completedLessonIds??[]};
  if (existing && existing.attendeeName === attendeeName && existing.attendeeEmail === attendeeEmail && existing.participation === participation) {
    enrollment.recipientUserId = existing.recipientUserId;
    if (status === 'active' && existing.status === 'active') enrollment.invitation = existing.invitation;
  }
  const previousBooking=o.bookings?.find(b=>b.id===enrollment.bookingId);
  if(!existing&&previousBooking?.payment.reference&&previousBooking.payment.reference!==paymentReference)invalid('bookingId','A paid or pending booking cannot receive extra participants. Create a new booking.');
  if(previousBooking&&previousBooking.organizer.userId!==userId)invalid('bookingId','Booking belongs to another organizer.');
  const booking=previousBooking?{...previousBooking,updatedAt:now}:{id:enrollment.bookingId!,organizer:{userId,name:organizerName||attendeeName,email:organizerEmail},origin:enrollment.source,payment:{state:'unpaid' as const,reference:'',version:0},createdAt:now,updatedAt:now};
  const bookings=[...(o.bookings??[]).filter(b=>b.id!==booking.id),booking];
  return {...o,bookings,updatedAt:now,enrollments:existing?o.enrollments.map(e=>e.id===existing.id?enrollment:e):[...o.enrollments,enrollment]};
}
export function coursesOwnedEnrollment(o:Offering,userId:string,id?:string,active=true) {
  const e=o.enrollments.find(e=>(e.userId===userId||e.recipientUserId===userId)&&(!id||e.id===id)&&(!active||e.status==='active'));
  if(!e || (active&&o.status==='cancelled')) throw new CoursesError(404,'Enrollment not found.');
  return e;
}
export function updateProgress(o:Offering,c:Course,userId:string,id:string|undefined,lessonId:string,completed:boolean,now=new Date().toISOString()):Offering {
  const e=coursesOwnedEnrollment(o,userId,id);
  if(!c.lessons.some(l=>l.id===lessonId&&l.published)) throw new CoursesError(404,'Lesson not found.');
  const ids=new Set(e.completedLessonIds); if(completed) ids.add(lessonId);else ids.delete(lessonId);
  return {...o,updatedAt:now,enrollments:o.enrollments.map(v=>v.id===e.id?{...v,completedLessonIds:[...ids],updatedAt:now}:v)};
}
export interface CoursesFulfillmentInput {reference:string;version:number;userId:string;attendeeName:string;action:'hold'|'confirm'|'release'|'revoke';guardianConfirmed?:boolean;participation?:'self'|'gift'|'guest';attendeeEmail?:string;giftMessage?:string;bookingId?:string;enrollmentId?:string;expectedUpdatedAt?:string}
/** Trusted server input only. A monotonically versioned reference fences out delayed grants. */
export function applyFulfillment(o:Offering,input:CoursesFulfillmentInput,now=new Date().toISOString()):Offering {
  const reference=text(input.reference,'reference',200,true);
  if(!Number.isSafeInteger(input.version)||input.version<1) invalid('version','Positive event version required.');
  let current=input.enrollmentId?o.enrollments.find(e=>e.id===input.enrollmentId):o.enrollments.find(e=>e.reference===reference);
  if(input.enrollmentId&&!current)throw new CoursesError(404,'Enrollment not found.');
  const booking=current?o.bookings?.find(b=>b.id===current!.bookingId):undefined;
  if(current&&current.source!=='payment'&&!input.enrollmentId&&!booking?.payment.reference)throw new CoursesError(409,'Reference is already used by an enrollment.');
  if(current&&current.userId!==input.userId)throw new CoursesError(409,'Fulfillment identity mismatch.');
  if(current&&current.reference!==reference){
    if(input.action!=='hold'||(booking?.payment.reference&&booking.payment.reference!==reference.split(':')[0])||current.updatedAt!==input.expectedUpdatedAt||current.attendeeName!==input.attendeeName||!['requested','held','active'].includes(current.status))throw new CoursesError(409,'Booking changed or already linked to a payment.');
    o={...o,enrollments:o.enrollments.map(e=>e.id===current!.id?{...e,reference}:e)};
    current=o.enrollments.find(e=>e.id===current!.id);
  }
  const version=Object.hasOwn(o.fulfillmentVersions,reference)?o.fulfillmentVersions[reference]:0;
  if(input.version<=version) return o;
  if(!current && input.action==='hold'&&!coursesRegistrationOpen(o,now)) throw new CoursesError(409,'Registration is closed.');
  if(input.action==='confirm'&&(!current || current.status!=='held'&&current.status!=='active')) throw new CoursesError(409,'Payment confirmation requires a held seat. Reconcile this payment.');
  const status=input.action==='hold'&&current?.status==='active'?'active':{hold:'held',confirm:'active',release:'cancelled',revoke:'revoked'}[input.action];
  let next=applyEnrollment(o,{...input,...(current?{attendeeName:current.attendeeName,attendeeEmail:current.attendeeEmail,participation:current.participation,giftMessage:current.giftMessage}:{}),id:current?.id,status,reason:`Fulfillment ${input.action}`,reference},'admin','payments',now,reference.split(':')[0]);
  const enrollment=next.enrollments.find(e=>e.reference===reference)!;
  next={...next,bookings:(next.bookings??[]).map(b=>b.id===enrollment.bookingId?{...b,...(!current?{origin:'payment' as const}:{}),payment:{state:input.action==='confirm'?'paid' as const:input.action==='hold'?'pending' as const:'review' as const,reference:reference.split(':')[0],version:input.version},updatedAt:now}:b),enrollments:next.enrollments.map(e=>e.reference===reference&&!current?{...e,source:'payment'}:e),fulfillmentVersions:{...next.fulfillmentVersions,[reference]:input.version}};
  return next;
}
