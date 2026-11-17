import { describe, it, expect } from 'vitest';
import { normalizeCourse, normalizeOffering, normalizeInstructor, projectCourse, projectOffering, applyEnrollment, updateProgress, applyFulfillment } from '../utils/courses';
const now = '2026-11-14T12:00:00.000Z';
const session = { id: 'session-1', title: 'Meeting', startsAt: '2027-01-01T10:00:00+02:00', endsAt: '2027-01-01T12:00:00+02:00', meetingUrl: 'https://meeting.example/secret', location: '' };
const course = () => normalizeCourse({ title: 'Retorică', status: 'published', lessons: [{ id:'lesson-1', title:'Lesson', content:'PRIVATE', published:true }] }, null, now);
const offering = () => normalizeOffering({ courseId: course().id, title:'January', status:'open', capacity:1, registrationMode:'request', sessions:[session] }, null, now);
describe('courses domain', () => {
 it('rejects invalid titles, unsafe URLs and impossible sessions', () => {
  expect(() => normalizeCourse({ title: '' },null,now)).toThrow();
  expect(() => normalizeInstructor({name:'A',image:'javascript:alert(1)'},null,now)).toThrow();
  expect(() => normalizeOffering({...offering(), sessions:[{...session,endsAt:session.startsAt}]},null,now)).toThrow();
  expect(() => normalizeOffering({...offering(), timezone:'Neverland'},null,now)).toThrow();
 });
 it('projects no persistence, lesson bodies, meeting URLs or personal data', () => {
  const p=projectCourse(course(),[]); const o=projectOffering(offering());
  expect(JSON.stringify(p)).not.toContain('PRIVATE'); expect(p).not.toHaveProperty('_rev');
  expect(JSON.stringify(o)).not.toContain('meeting.example'); expect(o).not.toHaveProperty('enrollments');
 });
 it('does not let a public request claim an active seat', () => {
  const o=applyEnrollment(offering(), {userId:'alice',attendeeName:'Alice'},'request','alice',now);
  expect(o.enrollments[0].status).toBe('requested'); expect(projectOffering(o).availableSeats).toBe(1);
 });
 it('enforces last-seat capacity and idempotent activation', () => {
  let o=applyEnrollment(offering(), {userId:'alice',attendeeName:'Alice',status:'active',reason:'Confirmed offline payment'},'admin','admin',now);
  o=applyEnrollment(o,{id:o.enrollments[0].id,status:'active',reason:'Confirmed offline payment'},'admin','admin',now);
  expect(projectOffering(o).availableSeats).toBe(0);
  expect(() => applyEnrollment(o,{userId:'bob',attendeeName:'Bob',status:'active',reason:'Manual'},'admin','admin',now)).toThrow();
  expect(() => normalizeOffering({...o,capacity:0},o,now)).toThrow();
 });
 it('preserves protected enrollment data through editor saves', () => {
  const o=applyEnrollment(offering(),{userId:'alice',attendeeName:'Alice',status:'active',reason:'Manual'},'admin','admin',now);
  expect(normalizeOffering({...o,enrollments:[]},o,now).enrollments).toEqual(o.enrollments);
 });
 it('requires active ownership for progress and validates lesson ids', () => {
  const c=course(); let o=applyEnrollment(offering(),{userId:'alice',attendeeName:'Alice',status:'active',reason:'Manual'},'admin','admin',now);
  expect(()=>updateProgress(o,c,'bob',undefined,'lesson-1',true,now)).toThrow();
  expect(()=>updateProgress(o,c,'alice',undefined,'missing',true,now)).toThrow();
  o=updateProgress(o,c,'alice',undefined,'lesson-1',true,now);
  expect(o.enrollments[0].completedLessonIds).toEqual(['lesson-1']);
 });
 it('rejects changed identity for a reused fulfillment reference and ignores old events', () => {
  const input={reference:'order-1-line-1',version:1,userId:'alice',attendeeName:'Alice',action:'hold' as const};
  let o=applyFulfillment(offering(),input,now);
  o=applyFulfillment(o,{...input,version:2,action:'confirm'},now);
  expect(()=>applyFulfillment(o,{...input,version:3,userId:'mallory'},now)).toThrow();
  o=applyFulfillment(o,{...input,version:3,action:'revoke'},now);
  o=applyFulfillment(o,{...input,version:2,action:'confirm'},now);
  expect(o.enrollments[0].status).toBe('revoked');
 });
 it('cannot convert a manual enrollment by colliding with its reference',()=>{
  const o=applyEnrollment(offering(),{userId:'alice',attendeeName:'Alice',reference:'shared-reference',status:'requested',reason:'Manual'},'admin','admin',now);
  expect(()=>applyFulfillment(o,{reference:'shared-reference',version:1,userId:'bob',attendeeName:'Bob',action:'hold'},now)).toThrow('Reference');
  expect(o.enrollments[0].source).toBe('manual');
 });

});
