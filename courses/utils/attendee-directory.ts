import { coursesFilterValues as multi } from './filter-values';
import { CoursesError } from './courses';
import { coursesEnrollmentLabels } from './admin-attendees';
export interface CoursesDirectoryRow {
 bookingId?:string;paymentState?:string;organizerName?:string;organizerEmail?:string;
 id:string; courseId:string; offeringId:string; offeringTitle:string; offeringStatus:string;
 attendeeName:string; attendeeEmail:string; userId:string; status:string; participation:string; createdAt:string; updatedAt:string;
}
export interface CoursesDirectoryTable {
 items:Array<CoursesDirectoryRow & {courseTitle:string}>; total:number; totalRecords:number; page:number; pages:number; limit:number;
 courses:Array<{id:string;title:string}>; offerings:Array<{id:string;title:string;courseId:string}>;
}
const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('ro');
export function buildCoursesAttendeeDirectory(rows:CoursesDirectoryRow[],courses:Array<{id:string;title:string}>,q:Record<string,unknown>):CoursesDirectoryTable {
 const text=(key:string,max=120)=>{const v=q[key]??'';if(typeof v!=='string'||v.length>max)throw new CoursesError(400,`Invalid ${key}.`);return v.trim();};
 const search=text('search'),courseId=multi(q.courseId,'courseId'),offeringId=multi(q.offeringId,'offeringId'),status=multi(q.status,'status',Object.keys(coursesEnrollmentLabels)),participation=multi(q.participation,'participation',['self','gift','guest']),sort=text('sort')||'name-asc';
 if(!['name-asc','name-desc','created-desc','created-asc','updated-desc','course-asc'].includes(sort))throw new CoursesError(400,'Invalid directory filter.');
 const number=(key:string,fallback:number,max:number)=>{const v=q[key]===undefined?fallback:Number(q[key]);if(!Number.isInteger(v)||v<1||v>max)throw new CoursesError(400,`Invalid ${key}.`);return v;};
 const limit=number('limit',20,50),requested=number('page',1,100000);
 const titles=new Map(courses.map(c=>[c.id,c.title]));
 const tokens=normalize(search).split(/\s+/).filter(Boolean);
 const items=rows.filter(r=>(!courseId.length||courseId.includes(r.courseId))&&(!offeringId.length||offeringId.includes(r.offeringId))&&(!status.length||status.includes(r.status))&&(!participation.length||participation.includes(r.participation||'self'))).map(r=>({...r,courseTitle:titles.get(r.courseId)||r.courseId})).filter(r=>{const haystack=normalize(`${r.attendeeName} ${r.attendeeEmail} ${r.userId} ${r.organizerName||''} ${r.organizerEmail||''} ${r.courseTitle} ${r.offeringTitle}`);return tokens.every(t=>haystack.includes(t));});
 items.sort((a,b)=>{
  const delta=sort==='name-desc'?normalize(b.attendeeName).localeCompare(normalize(a.attendeeName),'ro'):sort==='created-desc'?b.createdAt.localeCompare(a.createdAt):sort==='created-asc'?a.createdAt.localeCompare(b.createdAt):sort==='updated-desc'?b.updatedAt.localeCompare(a.updatedAt):sort==='course-asc'?a.courseTitle.localeCompare(b.courseTitle,'ro'):normalize(a.attendeeName).localeCompare(normalize(b.attendeeName),'ro');
  const direction=sort.endsWith('-desc')?-1:1;return delta||direction*(a.offeringId.localeCompare(b.offeringId)||a.id.localeCompare(b.id));
 });
 const total=items.length,pages=Math.max(1,Math.ceil(total/limit)),page=Math.min(requested,pages);
 return {items:items.slice((page-1)*limit,page*limit),total,totalRecords:rows.length,page,pages,limit,courses:[...courses].sort((a,b)=>a.title.localeCompare(b.title,'ro')),offerings:[...new Map(rows.filter(r=>!courseId.length||courseId.includes(r.courseId)).map(r=>[r.offeringId,{id:r.offeringId,title:r.offeringTitle,courseId:r.courseId}])).values()].sort((a,b)=>a.title.localeCompare(b.title,'ro'))};
}
