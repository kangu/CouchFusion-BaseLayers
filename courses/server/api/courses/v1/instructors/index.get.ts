import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../utils/courses-http';
export default coursesHandler('public',false,({event,service})=>service.publicInstructors(coursesQuery(event)));
