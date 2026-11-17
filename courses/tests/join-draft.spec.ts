import { describe,it,expect } from 'vitest';
import { readCoursesJoinDraft, storeCoursesJoinDraft, COURSES_JOIN_DRAFT_KEY, COURSES_JOIN_DRAFT_TTL } from '../app/utils/courses-join-draft';
const draft={slug:'platon',offeringId:'winter',attendeeName:'Alice',participation:'gift' as const,attendeeEmail:'a@example.test',giftMessage:'Hello',guardianConfirmed:false,bookingId:'booking',guests:[{attendeeName:'Bob',attendeeEmail:'b@example.test',guardianConfirmed:false}]};
describe('registration continuity',()=>{
 it('round trips only whitelisted data and expires after thirty minutes',()=>{
  const values=new Map<string,string>();storeCoursesJoinDraft({setItem:(k,v)=>values.set(k,v)},draft,1000);
  const raw=values.get(COURSES_JOIN_DRAFT_KEY)!;
  expect(readCoursesJoinDraft(raw,'platon',1001)).toEqual(draft);
  expect(readCoursesJoinDraft(raw,'other',1001)).toBeNull();
  expect(readCoursesJoinDraft(raw,'platon',1000+COURSES_JOIN_DRAFT_TTL)).toBeNull();
 });
 it('rejects corrupt, oversized and manipulated saved input',()=>{
  for(const d of [{...draft,guests:Array(5).fill(draft.guests[0])},{...draft,attendeeName:'a'.repeat(201)},{...draft,participation:'admin'},{...draft,guardianConfirmed:'true'}])expect(readCoursesJoinDraft(JSON.stringify({version:1,expiresAt:2000,draft:d}),'platon',1000)).toBeNull();
  expect(readCoursesJoinDraft('{','platon')).toBeNull();
 });
});
