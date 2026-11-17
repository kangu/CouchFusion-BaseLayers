import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../../utils/courses-http';
export default coursesHandler('user',true,({event,service,userId,body})=>service.request(coursesParam(event,'id'),body,userId));
