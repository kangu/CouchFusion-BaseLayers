import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../../utils/courses-http';
export default coursesHandler('user',false,({event,service,userId})=>service.access(coursesParam(event,'id'),userId,coursesEnrollmentParam(event)));
