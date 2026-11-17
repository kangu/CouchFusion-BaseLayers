import { describe,it,expect } from 'vitest';
import { CoursesError,normalizeCourse,normalizeOffering } from '../utils/courses';
import { createCoursesService } from '../server/utils/courses-service';
import type { CoursesRepository } from '../server/utils/courses-repository';
import type { Course,Offering } from '../utils/types';
export class MemoryCoursesRepository implements CoursesRepository {
 docs=new Map<string,any>(); sequence=0;
 async get<T>(type:string,id:string):Promise<T|null>{return structuredClone(this.docs.get(`${type}:${id}`)??null);}
 async save<T extends {_id:string;_rev?:string}>(doc:T):Promise<T>{const old=this.docs.get(doc._id);if((old?._rev??undefined)!==doc._rev)throw new CoursesError(409,'Conflict');const next={...structuredClone(doc),_rev:`${++this.sequence}-abc`};this.docs.set(doc._id,next);return structuredClone(next);}
 async query<T>(view:string,p:any):Promise<Array<{id:string;key:any;doc:T}>>{
 let rows=[...this.docs.values()].flatMap(doc=>{
 let key:any;
 if(view==='by_type')key=[doc.type,doc.id];
 else if(view==='public_catalog'&&doc.type==='courses_course'&&doc.status==='published')key=doc.id;
 else if(view==='public_instructors'&&doc.type==='courses_instructor'&&doc.status==='published')key=doc.id;
 else if(view==='offerings_by_course'&&doc.type==='courses_offering')key=[doc.courseId,doc.id];
 else if(view==='enrollments_by_user'&&doc.type==='courses_offering'&&doc.enrollments.some((e:any)=>(e.userId===p.startkey[0]||e.recipientUserId===p.startkey[0])))key=[p.startkey[0],doc.id];
 else return [];
 if(Array.isArray(key)){if(key[0]!==p.startkey[0]||key[1]<p.startkey[1])return [];}else if(key<p.startkey)return [];
 return [{id:doc._id,key,doc:structuredClone(doc)}];
 }).sort((a,b)=>JSON.stringify(a.key).localeCompare(JSON.stringify(b.key)));
 return rows.slice(p.skip??0,(p.skip??0)+(p.limit??50));
 }
}
const now='2026-11-14T12:00:00.000Z';
async function setup(mode:'free'|'request'='free'){
 const repo=new MemoryCoursesRepository(),s=createCoursesService(repo,()=>now);
 const c=await s.save('catalog',{title:'Curs',status:'published',lessons:[{id:'lesson',title:'Private',content:'PRIVATE MATERIAL',published:true}]}) as Course;
 const o=await s.save('offerings',{title:'Edition',courseId:c.id,status:'open',capacity:1,registrationMode:mode,sessions:[{id:'s',title:'Session',startsAt:'2027-01-01T10:00:00Z',endsAt:'2027-01-01T11:00:00Z',meetingUrl:'https://meeting.example/private'}]}) as Offering;
 return {repo,s,c,o};
}
describe('course services',()=>{
 it('CAS retry prevents two free registrations claiming the last seat',async()=>{
  const {s,o}=await setup();const results=await Promise.allSettled([s.request(o.id,{attendeeName:'Alice'},'alice'),s.request(o.id,{attendeeName:'Bob'},'bob')]);
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect((await s.get<Offering>('offerings',o.id)).enrollments).toHaveLength(1);
 });
 it('denies price/status injection and requires ownership of private materials',async()=>{
  const {s,o,c}=await setup('request');
  await expect(s.request(o.id,{attendeeName:'Alice',status:'active'},'alice')).rejects.toThrow();
  await s.request(o.id,{attendeeName:'Alice'},'alice');
  await expect(s.access(o.id,'alice')).rejects.toThrow();
  const updated=await s.get<Offering>('offerings',o.id);
  await s.adminEnrollment(o.id,{_rev:updated._rev,status:'active',reason:'Manual payment evidence verified'},'admin',updated.enrollments[0].id);
  expect((await s.access(o.id,'alice')).lessons[0].content).toBe('PRIVATE MATERIAL');
  await expect(s.access(o.id,'bob',updated.enrollments[0].id)).rejects.toThrow();
  expect(JSON.stringify(await s.detail(c.slug))).not.toContain('PRIVATE MATERIAL');
  expect(JSON.stringify(await s.detail(c.slug))).not.toContain('meeting.example');
 });
 it('rejects stale admin edits, preserves enrollments and hides drafts',async()=>{
  const {s,o,c}=await setup();await s.request(o.id,{attendeeName:'Alice'},'alice');
  await expect(s.save('offerings',{...o,title:'Overwrite'},o.id)).rejects.toThrow();
  await s.save('catalog',{...c,status:'draft'},c.id);
  await expect(s.detail(c.slug)).rejects.toThrow();expect((await s.catalog({})).items).toEqual([]);
 });
 it('only returns the current user records and strips internal notes',async()=>{
  const {s,o}=await setup();await s.request(o.id,{attendeeName:'Alice'},'alice');
  expect((await s.my('bob',{})).items).toEqual([]);
  expect((await s.my('alice',{})).items[0].enrollment.reason).toBe('');
 });
 it('rejects malformed public attendee input without internal errors',async()=>{
  const {s,o}=await setup();await expect(s.request(o.id,{attendeeName:{}},'alice')).rejects.toBeInstanceOf(CoursesError);
 });
 it('requires guardian confirmation on the saved child enrollment, including existing active records',async()=>{
  const {s,c,o}=await setup('request');
  await s.save('catalog',{...c,audience:'children'},c.id);
  const requested=await s.adminEnrollment(o.id,{_rev:o._rev,userId:'parent',attendeeName:'Child',status:'requested',reason:'Pending verification'},'admin');
  await expect(s.adminEnrollment(o.id,{_rev:requested.offering._rev,status:'active',reason:'Reviewed'},'admin',requested.enrollment!.id)).rejects.toThrow();
  const confirmed=await s.adminEnrollment(o.id,{_rev:requested.offering._rev,status:'active',guardianConfirmed:true,reason:'Guardian verified'},'admin',requested.enrollment!.id);
  expect(confirmed.enrollment!.guardianConfirmed).toBe(true);
  await expect(s.adminEnrollment(o.id,{_rev:confirmed.offering._rev,guardianConfirmed:false,reason:'Remove verification'},'admin',confirmed.enrollment!.id)).rejects.toThrow();
 });

});

describe('group and gift enrollment',()=>{
 it('saves a group atomically, charges one seat per attendee and is idempotent',async()=>{
  const {s,o}=await setup();
  await s.save('offerings',{...o,capacity:3},o.id);
  const body={bookingId:'booking-one',attendees:[{attendeeName:'Alice',participation:'self'},{attendeeName:'Bob',participation:'gift',attendeeEmail:'bob@example.test',giftMessage:'For you'},{attendeeName:'Carol',participation:'guest'}]};
  const first=await s.request(o.id,body,'alice');
  expect(first.enrollments).toHaveLength(3);
  expect(first.enrollments.every(e=>e.status==='active')).toBe(true);
  expect((await s.request(o.id,body,'alice')).enrollments.map(e=>e.id)).toEqual(first.enrollments.map(e=>e.id));
  const stored=await s.get<Offering>('offerings',o.id);
  expect(stored.enrollments).toHaveLength(3);
  expect(stored.enrollments[1]).toMatchObject({participation:'gift',attendeeEmail:'bob@example.test',giftMessage:'For you'});
 });
 it('rolls back the whole group when the last seat is unavailable',async()=>{
  const {s,o}=await setup();
  await expect(s.request(o.id,{bookingId:'too-large',attendees:[{attendeeName:'A'},{attendeeName:'B',participation:'guest'}]},'alice')).rejects.toThrow('No seats left');
  expect((await s.get<Offering>('offerings',o.id)).enrollments).toHaveLength(0);
 });
 it('rejects injected attendee fields, invalid gift emails and duplicate people',async()=>{
  const {s,o}=await setup('request');
  for(const attendees of [[{attendeeName:'A',status:'active'}],[{attendeeName:'A',participation:'gift'}],[{attendeeName:'A'},{attendeeName:'A'}]])await expect(s.request(o.id,{attendees},'alice')).rejects.toThrow();
  expect((await s.get<Offering>('offerings',o.id)).enrollments).toHaveLength(0);
 });
 it('retains pending email versions when delivery fails and protects revision conflicts',async()=>{
  const {repo,o}=await setup('request');
  const s=createCoursesService(repo,()=>now,async()=>{throw new Error('Queue offline');});
  const result=await s.request(o.id,{attendeeName:'A'},'alice');
  expect(result.enrollment).not.toHaveProperty('emailVersion');
  const stored=await s.get<Offering>('offerings',o.id);
  expect(stored.enrollments[0]).toMatchObject({emailVersion:1,emailDeliveredVersion:0});
  await s.acknowledgeEmail(o.id,stored.enrollments[0].id,1);
  const next=await s.get<Offering>('offerings',o.id);
  expect(next.enrollments[0].emailDeliveredVersion).toBe(1);
  await expect(s.adminEnrollment(o.id,{_rev:stored._rev,status:'active',reason:'Confirmed'},'admin',stored.enrollments[0].id)).rejects.toThrow();
 });
});


describe('recipient invitations',()=>{
 const secret='test-invitation-secret-'.repeat(3);
 async function gifted(){
  const {repo,o,c}=await setup();
  let current=now;
  const s=createCoursesService(repo,()=>current,undefined,secret);
  const result=await s.request(o.id,{attendeeName:'Recipient',participation:'gift',attendeeEmail:'recipient@example.test'},'organizer');
  return {s,repo,o,c,e:result.enrollment,advance:(date:string)=>current=date};
 }
 it('claims the existing seat once and gives both accounts indexed access',async()=>{
  const {s,o,e}=await gifted();
  const invite=await s.invite(o.id,e.id,'organizer');
  await expect(s.invite(o.id,e.id,'stranger')).rejects.toThrow();
  await expect(s.claim(invite.token,'organizer')).rejects.toThrow();
  const result=await s.claim(invite.token,'recipient');
  expect(result.enrollmentId).toBe(e.id);
  expect((await s.access(o.id,'recipient',e.id)).lessons).toHaveLength(1);
  expect((await s.access(o.id,'organizer',e.id)).lessons).toHaveLength(1);
  expect((await s.my('recipient',{})).items).toHaveLength(1);
  expect((await s.get<Offering>('offerings',o.id)).enrollments).toHaveLength(1);
  expect(JSON.stringify(await s.my('organizer',{}))).not.toMatch(/nonce|expiresAt|claimedBy|emailVersion/);
  await expect(s.claim(invite.token,'recipient')).resolves.toEqual(result);
  await expect(s.claim(invite.token,'another')).rejects.toThrow();
  await expect(s.invite(o.id,e.id,'organizer',true)).rejects.toThrow();
 });
 it('rejects tampering, expired and superseded invitations',async()=>{
  const {s,o,e,advance}=await gifted();
  const old=await s.invite(o.id,e.id,'organizer');
  await expect(s.claim(old.token.slice(0,-5)+'abcde','recipient')).rejects.toThrow();
  const fresh=await s.invite(o.id,e.id,'organizer',true);
  await expect(s.claim(old.token,'recipient')).rejects.toThrow();
  advance('2026-11-22T12:00:00.000Z');
  await expect(s.claim(fresh.token,'recipient')).rejects.toThrow();
 });
 it('allows only one concurrent claimant without consuming another seat',async()=>{
  const {s,o,e}=await gifted(),invite=await s.invite(o.id,e.id,'organizer');
  const claims=await Promise.allSettled([s.claim(invite.token,'one'),s.claim(invite.token,'two')]);
  expect(claims.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect((await s.get<Offering>('offerings',o.id)).enrollments).toHaveLength(1);
 });
 it('invalidates invitations on cancellation and removes recipient access on reassignment',async()=>{
  const {s,o,e}=await gifted(),invite=await s.invite(o.id,e.id,'organizer');
  await s.claim(invite.token,'recipient');
  let latest=await s.get<Offering>('offerings',o.id);
  await s.adminEnrollment(o.id,{_rev:latest._rev,attendeeEmail:'replacement@example.test',reason:'Recipient correction'},'admin',e.id);
  await expect(s.access(o.id,'recipient',e.id)).rejects.toThrow();
  await expect(s.claim(invite.token,'recipient')).rejects.toThrow();
  const replacement=await s.invite(o.id,e.id,'organizer');
  latest=await s.get<Offering>('offerings',o.id);
  await s.adminEnrollment(o.id,{_rev:latest._rev,status:'cancelled',reason:'Cancelled'},'admin',e.id);
  await expect(s.claim(replacement.token,'replacement')).rejects.toThrow();
 });
 it('does not create an invitation for a stale notification recipient',async()=>{
  const {s,o,e}=await gifted();const before=await s.get<Offering>('offerings',o.id);
  await s.adminEnrollment(o.id,{_rev:before._rev,attendeeEmail:'changed@example.test',reason:'Correction'},'admin',e.id);
  await expect(s.prepareInvitation(o.id,e.id,'organizer',false,before.enrollments[0].emailVersion)).rejects.toThrow('notification changed');
 });
 it('fails closed without a configured signing key',async()=>{
  const {repo,o,e}=await gifted();const s=createCoursesService(repo,()=>now);
  await expect(s.invite(o.id,e.id,'organizer')).rejects.toThrow('not configured');
 });
});

describe('booking model',()=>{
 it('supports accountless organizers, extra guests and separate attendance/payment state',async()=>{
  const {s,o,repo}=await setup('request');
  const first=await s.adminEnrollment(o.id,{_rev:o._rev,organizerName:'Organizer',organizerEmail:'organizer@example.invalid',attendeeName:'First',status:'requested',reason:'Phone booking'},'admin');
  const booking=first.offering.bookings![0];
  expect(booking.organizer).toEqual({userId:'',name:'Organizer',email:'organizer@example.invalid'});
  expect(booking.payment.state).toBe('unpaid');expect(first.enrollment!.attendeeEmail).toBe('organizer@example.invalid');
  const second=await s.adminEnrollment(o.id,{_rev:first.offering._rev,bookingId:booking.id,attendeeName:'Guest',participation:'guest',status:'requested',reason:'Extra guest'},'admin');
  expect(second.offering.bookings).toHaveLength(1);expect(new Set(second.offering.enrollments.map(e=>e.bookingId)).size).toBe(1);
  const saved=await s.save('offerings',{...second.offering,title:'Updated'},o.id) as Offering;
  expect(saved.bookings).toEqual(second.offering.bookings);
  await s.adminEnrollment(o.id,{_rev:saved._rev,status:'active',reason:'Complimentary place'},'admin',first.enrollment!.id);
  const updated=await s.get<Offering>('offerings',o.id);
  expect(updated.enrollments[0].status).toBe('active');expect(updated.bookings![0].payment.state).toBe('unpaid');
 });
});
