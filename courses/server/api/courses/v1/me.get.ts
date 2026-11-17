import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../utils/courses-http';
export default coursesHandler('user',false,({event,service,userId})=>service.my(userId,coursesQuery(event)));
