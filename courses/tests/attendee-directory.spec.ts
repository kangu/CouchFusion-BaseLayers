import {describe,it,expect} from 'vitest';
import {buildCoursesAttendeeDirectory,type CoursesDirectoryRow} from '../utils/attendee-directory';
const courses=[{id:'a',title:'Filosofie'},{id:'b',title:'Istorie'}];
const row=(i:number):CoursesDirectoryRow=>({id:`e${i}`,courseId:i%2?'a':'b',offeringId:`o${i%2}`,offeringTitle:'Ediție',offeringStatus:'open',attendeeName:i===25?'Ștefan Ionescu':`Participant ${String(i).padStart(2,'0')}`,attendeeEmail:`test${i}@example.invalid`,userId:'organizer',status:i%2?'active':'requested',participation:i%2?'gift':'self',createdAt:'2026-11-14T10:00:00Z',updatedAt:'2026-11-14T10:00:00Z'});
const rows=Array.from({length:45},(_,i)=>row(i));
describe('attendee directory',()=>{
 it('searches the entire projection before paging, ignoring Romanian accents',()=>{const t=buildCoursesAttendeeDirectory(rows,courses,{search:'stefan filosofie',limit:10});expect(t.total).toBe(1);expect(t.items[0].id).toBe('e25');});
 it('combines filters, sorts stably and clamps pages',()=>{const t=buildCoursesAttendeeDirectory(rows,courses,{courseId:'a',status:'active',participation:'gift',sort:'name-desc',limit:10,page:999});expect(t.total).toBe(22);expect(t.page).toBe(3);expect(t.items).toHaveLength(2);expect(t.offerings).toHaveLength(1);});
 it('paginates without duplicates and preserves distinct enrollments for the same person',()=>{const items=[1,2,3].flatMap(page=>buildCoursesAttendeeDirectory(rows,courses,{limit:20,page}).items);expect(new Set(items.map(r=>r.id)).size).toBe(45);expect(buildCoursesAttendeeDirectory([row(1),{...row(1),id:'other'}],courses,{}).total).toBe(2);});
 it('matches multiple choices within fields and intersects different fields',()=>{
 const t=buildCoursesAttendeeDirectory(rows,courses,{courseId:['a','b'],status:['active','requested'],participation:['gift']});
 expect(t.total).toBe(22);expect(t.offerings).toHaveLength(2);
 expect(buildCoursesAttendeeDirectory(rows,courses,{courseId:['b'],participation:['gift']}).total).toBe(0);
 });
 it('rejects invalid criteria',()=>{for(const q of [{status:'bad'},{sort:'sql'},{participation:'bad'},{page:0},{limit:51},{search:'x'.repeat(121)},{courseId:[null]},{courseId:Array(51).fill('a')}])expect(()=>buildCoursesAttendeeDirectory(rows,courses,q)).toThrow();});
});
