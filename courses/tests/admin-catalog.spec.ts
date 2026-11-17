import { describe, it, expect } from 'vitest';
import { buildCoursesAdminTable } from '../utils/admin-catalog';
const now='2026-11-14T12:00:00Z';
const course=(id:string,title=id)=>({kind:'course',id,title,slug:id,category:'Filosofie',status:'published',audience:'adults',instructorIds:['i1'],lessonCount:0,updatedAt:now});
const offering=(id:string,courseId:string,date:string,mode='online')=>({kind:'offering',id,courseId,title:id,status:'open',mode,timezone:'Europe/Bucharest',sessions:[{startsAt:date,endsAt:date.replace('10:00','12:00')}]});
const base=[course('roma','Călătorie în Roma'),{kind:'instructor',id:'i1',name:'Theodor Paleologu'}];
describe('admin course overview',()=>{
 it('matches any selected category before pagination and retains legacy category queries',()=>{
  const rows=[course('a'),{...course('b'),category:'Istorie'},{...course('c'),category:'Artă'}];
  expect(buildCoursesAdminTable(rows,{categories:['Filosofie','Istorie'],limit:1}).total).toBe(2);
  expect(buildCoursesAdminTable(rows,{categories:'Istorie'}).items[0].id).toBe('b');
  expect(buildCoursesAdminTable(rows,{category:'Artă'}).items[0].id).toBe('c');
  expect(()=>buildCoursesAdminTable(rows,{categories:[{}]})).toThrow();
  expect(()=>buildCoursesAdminTable(rows,{categories:Array(51).fill('Artă')})).toThrow();
 });
 it('combines choices with OR and intersects independent filters',()=>{
  const rows=[course('a'),{...course('b'),status:'draft',instructorIds:[]},course('c'),offering('future','a','2027-01-01T10:00:00Z'),offering('past','c','2025-01-01T10:00:00Z')];
  expect(buildCoursesAdminTable(rows,{status:['published','draft'],instructor:['i1','unassigned']},now).total).toBe(3);
  expect(buildCoursesAdminTable(rows,{schedule:['upcoming','unscheduled']},now).items.map(r=>r.id)).toEqual(['a','b']);
  expect(buildCoursesAdminTable(rows,{schedule:['upcoming','unscheduled'],mode:['online']},now).items.map(r=>r.id)).toEqual(['a']);
  expect(buildCoursesAdminTable(rows,{schedule:['past','upcoming'],mode:['online','in-person']},now).total).toBe(2);
  expect(()=>buildCoursesAdminTable(rows,{status:['published','bad']},now)).toThrow();
 });
 it('matches typos and Romanian diacritics across title and lector names',()=>{
  expect(buildCoursesAdminTable(base,{search:'calatroie paleolgu'},now).total).toBe(1);
  expect(buildCoursesAdminTable(base,{search:'xyzmissing'},now).total).toBe(0);
 });
 it('filters and sorts before pagination across the full catalog',()=>{
  const rows=[...Array.from({length:55},(_,i)=>course(`c${i}`,`Course ${String(i).padStart(2,'0')}`))];
  expect(buildCoursesAdminTable(rows,{search:'Course 54',limit:10},now).items[0].id).toBe('c54');
  expect(buildCoursesAdminTable(rows,{sort:'title-desc',page:2,limit:10},now).items[0].title).toBe('Course 44');
 });
 it('selects the next edition and counts distinct teaching dates in its timezone',()=>{
  const o=offering('next','roma','2027-01-01T10:00:00Z');
  o.sessions.push({startsAt:'2027-01-01T14:00:00Z',endsAt:'2027-01-01T16:00:00Z'},{startsAt:'2027-01-02T23:30:00Z',endsAt:'2027-01-03T00:30:00Z'});
  const result=buildCoursesAdminTable([...base,offering('past','roma','2025-01-01T10:00:00Z'),o],{},now);
  expect(result.items[0].schedule).toMatchObject({id:'next',days:2,startDate:'2027-01-01'});
 });
 it('requires date, mode and days filters to match the same edition',()=>{
  const rows=[...base,offering('a','roma','2027-01-01T10:00:00Z','online'),offering('b','roma','2028-01-01T10:00:00Z','in-person')];
  expect(buildCoursesAdminTable(rows,{mode:'in-person',dateTo:'2027-12-31'},now).total).toBe(0);
  expect(buildCoursesAdminTable(rows,{dateFrom:'2028-01-01'},now).items[0].schedule?.id).toBe('b');
 });
 it('shows missing schedules and missing lector assignments honestly',()=>{
  const result=buildCoursesAdminTable([{...course('x'),instructorIds:[]}],{schedule:'unscheduled',instructor:'unassigned'},now);
  expect(result.items[0]).toMatchObject({schedule:null,instructors:[]});
 });
 it('rejects invalid dates, enum values and oversized searches',()=>{
  for(const q of [{dateFrom:'2027-02-30'},{status:'bad'},{search:'a'.repeat(121)},{minDays:4,maxDays:2}])expect(()=>buildCoursesAdminTable(base,q,now)).toThrow();
 });
});
