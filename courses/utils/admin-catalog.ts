import { coursesFilterValues as multi } from './filter-values';
import { emptyCoursesEnrollmentCounts, type CoursesEnrollmentCounts } from './admin-attendees';
import { CoursesError } from './courses';
import type { PublicationStatus, DeliveryMode } from './types';
export type CoursesAdminIndexRow =
 | {kind:'course'; id:string; slug:string; title:string; category:string; status:PublicationStatus; audience:string; instructorIds:string[]; lessonCount:number; updatedAt:string}
 | {kind:'instructor'; id:string; name:string}
 | {kind:'offering'; id:string; courseId:string; title:string; status:string; mode:DeliveryMode; timezone:string; capacity?:number; sessions:Array<{startsAt:string;endsAt:string}>;counts?:CoursesEnrollmentCounts};
export interface CoursesAdminSchedule {id:string;title:string;mode:DeliveryMode;timezone:string;startsAt:string;endsAt:string;startDate:string;days:number}
export interface CoursesAdminRow {id:string;slug:string;title:string;category:string;status:PublicationStatus;audience:string;lessonCount:number;instructors:Array<{id:string;name:string}>;schedule:CoursesAdminSchedule|null;editionCount:number;upcomingCount:number;updatedAt:string;attendees:CoursesEnrollmentCounts}
export interface CoursesAdminTable {items:CoursesAdminRow[];total:number;catalogTotal:number;page:number;pages:number;limit:number;facets:{instructors:Array<{id:string;name:string}>;categories:string[]}}
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
// Bounded optimal-string-alignment distance: insertion, removal, substitution and transposition.
function distance(a:string,b:string):number {
 const d=Array.from({length:a.length+1},()=>Array(b.length+1).fill(0));
 for(let i=0;i<=a.length;i++)d[i][0]=i;
 for(let j=0;j<=b.length;j++)d[0][j]=j;
 for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){
  d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
  if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1);
 }
 return d[a.length][b.length];
}
export function coursesFuzzyScore(text:string,query:string):number|null {
 if(!query)return 0;
 const words=normalize(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean),tokens=normalize(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
 let score=0;
 for(const token of tokens){
  let best=Infinity;const tolerance=token.length>=8?2:token.length>=4?1:0;
  for(const word of words){
   if(word===token){best=0;break;}
   if(word.startsWith(token)){best=Math.min(best,.25);continue;}
   if(Math.abs(word.length-token.length)>tolerance)continue;
   const delta=distance(token,word);if(delta<=tolerance)best=Math.min(best,delta+1);
  }
  if(!Number.isFinite(best))return null;score+=best;
 }
 return score;
}
function text(q:Record<string,unknown>,key:string,max=120){const value=q[key]??'';if(typeof value!=='string'||value.length>max)throw new CoursesError(400,`Invalid ${key}.`);return value.trim();}
function choice(q:Record<string,unknown>,key:string,values:string[],fallback=''){const value=text(q,key)||fallback;if(!values.includes(value))throw new CoursesError(400,`Invalid ${key}.`);return value;}
function integer(q:Record<string,unknown>,key:string,min:number,max:number,fallback:number){const raw=q[key];if(raw===undefined||raw==='')return fallback;const n=Number(raw);if(!Number.isInteger(n)||n<min||n>max)throw new CoursesError(400,`Invalid ${key}.`);return n;}
function date(q:Record<string,unknown>,key:string){const value=text(q,key,10);if(value&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value))throw new CoursesError(400,`Invalid ${key}.`);return value;}
export function coursesLocalDate(value:string,timezone:string){const parts=new Intl.DateTimeFormat('en-US',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value));const p=(type:string)=>parts.find(x=>x.type===type)?.value;return `${p('year')}-${p('month')}-${p('day')}`;}
export function buildCoursesAdminTable(records:CoursesAdminIndexRow[],query:Record<string,unknown>,now=new Date().toISOString()):CoursesAdminTable {
 const search=text(query,'search');
 const categories=multi(query.categories ?? query.category,'categories');
 const instructor=multi(query.instructor,'instructor');
 const status=multi(query.status,'status',['draft','published','archived']);
 const audience=multi(query.audience,'audience',['adults','children']);
 const mode=multi(query.mode,'mode',['online','in-person']);
 const schedule=multi(query.schedule,'schedule',['upcoming','past','unscheduled']);
 const sort=choice(query,'sort',['relevance','title-asc','title-desc','start-asc','start-desc','days-asc','days-desc','updated-desc'],'relevance');
 const dateFrom=date(query,'dateFrom'),dateTo=date(query,'dateTo');
 const minDays=integer(query,'minDays',1,100,1),maxDays=integer(query,'maxDays',1,100,100);
 if(minDays>maxDays||dateFrom&&dateTo&&dateFrom>dateTo)throw new CoursesError(400,'Invalid filter range.');
 const limit=integer(query,'limit',1,50,20),requestedPage=integer(query,'page',1,100000,1);
 const instructors=records.filter((r):r is Extract<CoursesAdminIndexRow,{kind:'instructor'}>=>r.kind==='instructor').map(({id,name})=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,'ro'));
 const instructorMap=new Map(instructors.map(i=>[i.id,i]));
 const courses=records.filter((r):r is Extract<CoursesAdminIndexRow,{kind:'course'}>=>r.kind==='course');
 const schedules=new Map<string,CoursesAdminSchedule[]>();
 for(const o of records){
  if(o.kind!=='offering'||['draft','cancelled'].includes(o.status)||!o.sessions.length)continue;
  const sessions=[...o.sessions].sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
  const startsAt=sessions[0].startsAt,endsAt=sessions.reduce((latest,s)=>Date.parse(s.endsAt)>Date.parse(latest)?s.endsAt:latest,sessions[0].endsAt);
  const item={id:o.id,title:o.title,mode:o.mode,timezone:o.timezone,startsAt,endsAt,startDate:coursesLocalDate(startsAt,o.timezone),days:new Set(sessions.map(s=>coursesLocalDate(s.startsAt,o.timezone))).size};
  schedules.set(o.courseId,[...(schedules.get(o.courseId)??[]),item]);
 }
 const rankSchedule=(a:CoursesAdminSchedule,b:CoursesAdminSchedule)=>{
  const af=Date.parse(a.endsAt)>=Date.parse(now),bf=Date.parse(b.endsAt)>=Date.parse(now);
  return af!==bf?(af?-1:1):af?Date.parse(a.startsAt)-Date.parse(b.startsAt):Date.parse(b.startsAt)-Date.parse(a.startsAt);
 };
 // Every edition counts toward the course's edition link; upcoming = not cancelled and not yet ended (or not scheduled yet).
 const editionTotals=new Map<string,{all:number;upcoming:number}>();
 for(const o of records){if(o.kind!=='offering')continue;const t=editionTotals.get(o.courseId)??{all:0,upcoming:0};t.all++;
  if(o.status!=='cancelled'&&o.sessions.some(s=>Date.parse(s.endsAt)>=Date.parse(now)))t.upcoming++;editionTotals.set(o.courseId,t);}
 const counts=new Map<string,CoursesEnrollmentCounts>();
 for(const o of records){if(o.kind!=='offering'||o.status==='cancelled')continue;const c=counts.get(o.courseId)??emptyCoursesEnrollmentCounts();for(const key of Object.keys(c) as Array<keyof CoursesEnrollmentCounts>)c[key]+=o.counts?.[key]??0;counts.set(o.courseId,c);}
 const matched:Array<{row:CoursesAdminRow;score:number}>=[];
 for(const c of courses){
  if(status.length&&!status.includes(c.status)||audience.length&&!audience.includes(c.audience)||categories.length>0&&!categories.includes(c.category))continue;
  if(instructor.length&&!instructor.some(id=>id==='unassigned'?!c.instructorIds.length:c.instructorIds.includes(id)))continue;
  const lectors=c.instructorIds.map(id=>instructorMap.get(id)??{id,name:'Lector indisponibil'});
  const score=coursesFuzzyScore(`${c.title} ${c.slug} ${c.category} ${lectors.map(i=>i.name).join(' ')}`,search);if(score===null)continue;
  const editions=schedules.get(c.id)??[];
  const matching=editions.filter(o=>(!mode.length||mode.includes(o.mode))&&(!dateFrom||o.startDate>=dateFrom)&&(!dateTo||o.startDate<=dateTo)&&o.days>=minDays&&o.days<=maxDays&&(!schedule.length||schedule.includes('upcoming')&&Date.parse(o.endsAt)>=Date.parse(now)||schedule.includes('past')&&Date.parse(o.endsAt)<Date.parse(now)));
  const hasEditionConstraints=!!(mode.length||dateFrom||dateTo||query.minDays||query.maxDays);
  const acceptsUnscheduled=!editions.length&&!hasEditionConstraints&&(!schedule.length||schedule.includes('unscheduled'));
  if(!matching.length&&!acceptsUnscheduled)continue;
  matched.push({score,row:{id:c.id,slug:c.slug,title:c.title,category:c.category,status:c.status,audience:c.audience,lessonCount:c.lessonCount,instructors:lectors,schedule:matching.sort(rankSchedule)[0]??null,editionCount:editionTotals.get(c.id)?.all??0,upcomingCount:editionTotals.get(c.id)?.upcoming??0,updatedAt:c.updatedAt,attendees:counts.get(c.id)??emptyCoursesEnrollmentCounts()}});
 }
 matched.sort((a,b)=>{
  let delta=0;
  if(sort==='relevance')delta=a.score-b.score;
  else if(sort.startsWith('title'))delta=a.row.title.localeCompare(b.row.title,'ro')*(sort.endsWith('desc')?-1:1);
  else if(sort==='updated-desc')delta=Date.parse(b.row.updatedAt)-Date.parse(a.row.updatedAt);
  else {const av=sort.startsWith('days')?a.row.schedule?.days:a.row.schedule?Date.parse(a.row.schedule.startsAt):undefined;const bv=sort.startsWith('days')?b.row.schedule?.days:b.row.schedule?Date.parse(b.row.schedule.startsAt):undefined;
   delta=av===undefined?(bv===undefined?0:1):bv===undefined?-1:(av-bv)*(sort.endsWith('desc')?-1:1);
  }
  return delta||a.row.title.localeCompare(b.row.title,'ro')||a.row.id.localeCompare(b.row.id);
 });
 const total=matched.length,pages=Math.max(1,Math.ceil(total/limit)),page=Math.min(requestedPage,pages);
 return {items:matched.slice((page-1)*limit,page*limit).map(x=>x.row),total,catalogTotal:courses.length,page,pages,limit,facets:{instructors,categories:[...new Set(courses.map(c=>c.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ro'))}};
}
