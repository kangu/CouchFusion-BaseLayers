import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../utils/courses-http';
export default coursesHandler('admin',false,({event,service})=>service.list('instructors',coursesQuery(event)));
