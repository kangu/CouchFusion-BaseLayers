import type { CourseEnrollment, EnrollmentStatus } from './types';
export interface CoursesEnrollmentCounts { active: number; held: number; requested: number; cancelled: number; revoked: number }
export const emptyCoursesEnrollmentCounts = (): CoursesEnrollmentCounts => ({active:0,held:0,requested:0,cancelled:0,revoked:0});
export interface CoursesRosterEdition { id:string; title:string; status:string; _rev:string; capacity:number; counts:CoursesEnrollmentCounts }
export interface CoursesRosterRow { offeringId:string; offeringTitle:string; offeringStatus:string; _rev:string; enrollment:Omit<CourseEnrollment,'completedLessonIds'> }
export const coursesEnrollmentLabels: Record<EnrollmentStatus,string> = {active:'Confirmat',held:'Loc rezervat',requested:'În așteptare',cancelled:'Anulat',revoked:'Acces retras'};
