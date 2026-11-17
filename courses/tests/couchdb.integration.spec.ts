import { describe,it,expect,afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createCoursesRepository } from '../server/utils/courses-repository';
import { createCoursesService } from '../server/utils/courses-service';
import type { Course,Offering } from '../utils/types';
const enabled=process.env.COURSES_COUCHDB_TEST==='1'&&!!process.env.COUCHDB_ADMIN_AUTH;
const prefix=`courses-test-${randomUUID()}`,base=(process.env.COUCHDB_URL??'http://127.0.0.1:5984').replace(/\/$/,'');
const repo=createCoursesRepository({baseUrl:base,prefix,adminAuth:process.env.COUCHDB_ADMIN_AUTH});
const service=createCoursesService(repo,()=> '2026-11-14T12:00:00.000Z');
let created=false;
afterAll(async()=>{if(created) {const res=await fetch(`${base}/${prefix}-courses`,{method:'DELETE',headers:{Authorization:`Basic ${process.env.COUCHDB_ADMIN_AUTH}`}});expect(res.ok).toBe(true);}});
describe.skipIf(!enabled)('isolated real CouchDB course integration',()=>{
 it('initializes private indexes and enforces capacity with actual revision conflicts',async()=>{
  const c=await service.save('catalog',{title:'Integration course',status:'published'}) as Course;created=true;
  const o=await service.save('offerings',{title:'Test offering',courseId:c.id,status:'open',registrationMode:'free',capacity:1,sessions:[{title:'Test session',startsAt:'2027-01-01T10:00:00Z',endsAt:'2027-01-01T11:00:00Z'}]}) as Offering;
  const outcomes=await Promise.allSettled([service.request(o.id,{attendeeName:'A'},'constructor'),service.request(o.id,{attendeeName:'B'},'__proto__')]);
  expect(outcomes.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect((await service.detail(c.slug)).offerings[0].availableSeats).toBe(0);
  expect((await service.catalog({})).items).toHaveLength(1);
  const table=await service.adminTable({search:'Integraton'});
  expect(table.total).toBe(1);
  expect(table.items[0].schedule).toMatchObject({days:1,startDate:'2027-01-01'});
  expect(JSON.stringify(table)).not.toMatch(/enrollments|meetingUrl|fulfillmentVersions|_rev/);
  const owner=(await service.get<Offering>('offerings',o.id)).enrollments[0].userId;
  expect((await service.my(owner,{})).items).toHaveLength(1);
  expect([401,403]).toContain((await fetch(`${base}/${prefix}-courses/_all_docs`)).status);
  await expect(service.save('offerings',{...o,title:'stale'},o.id)).rejects.toThrow();
 });
 it('pages projected course rosters and derives counts without loading offering documents',async()=>{
  const c=await service.save('catalog',{title:'Roster integration',status:'published'}) as Course;created=true;
  let o=await service.save('offerings',{title:'Roster edition',courseId:c.id,status:'open',capacity:60,sessions:[{title:'Session',startsAt:'2027-01-01T10:00:00Z',endsAt:'2027-01-01T11:00:00Z'}]}) as Offering;
  const {applyEnrollment}=await import('../utils/courses');
  for(let i=0;i<45;i++)o=applyEnrollment(o,{userId:'u'+i,attendeeName:'Attendee '+i,status:i<30?'active':'requested',reason:'Integration'},'admin','admin');
  await repo.save(o);
  const editions=await service.rosterEditions(c.id,{});
  expect(editions.items[0].counts).toMatchObject({active:30,requested:15});
  expect((await service.adminTable({search:'Roster integration'})).items[0].attendees).toMatchObject({active:30,requested:15});
  const other=await service.save('catalog',{title:'Other roster',status:'published'}) as Course;
  expect((await service.attendeeDirectory({courseId:other.id,offeringId:o.id})).items).toHaveLength(0);
  const directory=await service.attendeeDirectory({courseId:c.id,limit:10,sort:'name-desc'});
  expect(directory.total).toBe(45);expect(directory.items).toHaveLength(10);
  const pages=await Promise.all([1,2,3,4,5].map(page=>service.attendeeDirectory({courseId:c.id,limit:10,page,sort:'name-desc'})));
  expect(new Set(pages.flatMap(p=>p.items.map(r=>r.id))).size).toBe(45);
  const multi=await service.attendeeDirectory({courseId:c.id,status:['active','requested'],limit:10,page:3,sort:'name-desc'});
  expect(multi.total).toBe(45);expect(multi.items.map(r=>r.id)).toEqual(pages[2].items.map(r=>r.id));
  expect((await service.attendeeDirectory({courseId:c.id,search:'Attendee 44'})).total).toBe(1);
  expect(directory.offerings.some(e=>e.id===o.id)).toBe(true);
  expect(JSON.stringify(directory)).not.toMatch(/giftMessage|reason|completedLessonIds|fulfillmentVersions|_rev/);
  const pending=await service.pendingEmails();expect(pending).toContain(o.id);
 });

 it('indexes claimed recipient access on the existing offering without duplicating seats',async()=>{
  const s=createCoursesService(repo,undefined,undefined,'integration-secret-'.repeat(3));
  const c=await s.save('catalog',{title:'Invitation integration',status:'published'}) as Course;created=true;
  const o=await s.save('offerings',{title:'Gift edition',courseId:c.id,status:'open',registrationMode:'free',capacity:2,sessions:[{title:'Session',startsAt:'2027-01-01T10:00:00Z',endsAt:'2027-01-01T11:00:00Z'}]}) as Offering;
  const joined=await s.request(o.id,{attendeeName:'Guest',participation:'gift',attendeeEmail:'guest@example.invalid'},'organizer-integration');
  const invite=await s.invite(o.id,joined.enrollment.id,'organizer-integration');
  await s.claim(invite.token,'recipient-integration');
  expect((await s.my('recipient-integration',{})).items.map(i=>i.enrollment.id)).toEqual([joined.enrollment.id]);
  expect((await s.my('organizer-integration',{})).items).toHaveLength(1);
  expect((await s.adminTable({search:'Invitation integration'})).items[0].attendees.active).toBe(1);
 });

});
