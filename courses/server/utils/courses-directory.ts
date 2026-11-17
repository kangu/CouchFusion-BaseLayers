import { CoursesError } from '../../utils/courses';
import { coursesFilterValues } from '../../utils/filter-values';
import { buildCoursesAttendeeDirectory,type CoursesDirectoryRow } from '../../utils/attendee-directory';
import type { CoursesRepository } from './courses-repository';
/** Page directly through projected CouchDB keys; only free text needs a bounded residual scan. */
export async function queryCoursesDirectory(repo:CoursesRepository,q:Record<string,unknown>){
 const validated=buildCoursesAttendeeDirectory([],[],q),limit=validated.limit,requested=Number(q.page??1),sort=String(q.sort||'name-asc');
 const [courseRows,editionRows]=await Promise.all([repo.query<{id:string;title:string}>('course_labels',{limit:10001}),repo.query<{id:string;courseId:string;title:string}>('edition_labels',{limit:10001})]);
 if(courseRows.length>10000||editionRows.length>10000)throw new CoursesError(503,'Too many facet options.');
 const courses=courseRows.map(r=>r.doc),courseIds=coursesFilterValues(q.courseId,'courseId'),offeringIds=coursesFilterValues(q.offeringId,'offeringId');
 const statuses=coursesFilterValues(q.status,'status'),kinds=coursesFilterValues(q.participation,'participation');
 const scope=offeringIds.length?'offering':courseIds.length?'course':'all',ids=offeringIds.length?offeringIds:courseIds.length?courseIds:[''];
 const descending=sort.endsWith('-desc'),indexSort=sort.startsWith('created')?'created':sort.startsWith('updated')?'updated':'name';
 const prefixes=ids.flatMap(id=>(statuses.length?statuses:['']).flatMap(status=>(kinds.length?kinds:['']).map(kind=>[scope,id,status,kind,indexSort])));
 if(prefixes.length>100)throw new CoursesError(400,'Alege mai puține combinații de filtre.');
 const range=(prefix:unknown[],reverse=false)=>reverse?{startkey:[...prefix,{}],endkey:prefix,descending:true}:{startkey:prefix,endkey:[...prefix,{}]};
 const count=async(prefix:unknown[])=>Number((await repo.query<number>('attendee_sorted',{...range(prefix),reduce:true}))[0]?.doc??0);
 const totalRecords=await count(['all','','','','name']);
 const needsResidual=!!String(q.search||'').trim()||sort==='course-asc'||(offeringIds.length>0&&courseIds.length>0);
 const counts=await Promise.all(prefixes.map(count)),total=counts.reduce((a,b)=>a+b,0),pages=Math.max(1,Math.ceil(total/limit)),page=Math.min(requested,pages);
 const facets={courses:courses.sort((a,b)=>a.title.localeCompare(b.title,'ro')),offerings:editionRows.map(r=>r.doc).filter(e=>!courseIds.length||courseIds.includes(e.courseId)).sort((a,b)=>a.title.localeCompare(b.title,'ro'))};
 if(needsResidual&&total>2000)throw new CoursesError(422,'Restrânge selecția la un curs sau o ediție înainte de căutarea text / ordonarea după curs (maximum 2.000 de participanți).');
 const direct=prefixes.length===1&&!needsResidual;
 const rows=(await Promise.all(prefixes.map(prefix=>repo.query<CoursesDirectoryRow>('attendee_sorted',{...range(prefix,descending),reduce:false,limit:needsResidual?2001:direct?limit:page*limit,...(direct?{skip:(page-1)*limit}:{})})))).flatMap(v=>v.map(r=>r.doc));
 if(needsResidual){const result=buildCoursesAttendeeDirectory(rows,courses,q);return {...result,totalRecords,...facets};}
 const titles=new Map(courses.map(c=>[c.id,c.title]));
 const items=direct?rows:buildCoursesAttendeeDirectory(rows,courses,{sort,limit,page}).items;
 return {items:items.map(r=>({...r,courseTitle:titles.get(r.courseId)||r.courseId})),total,totalRecords,page,pages,limit,...facets};
}
