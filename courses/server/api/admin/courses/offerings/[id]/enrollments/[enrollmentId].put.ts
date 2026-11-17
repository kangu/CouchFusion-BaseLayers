import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../../../utils/courses-http';
export default coursesHandler('admin',true,({event,service,body,userId})=>service.adminEnrollment(coursesParam(event,'id'),body,userId,coursesParam(event,'enrollmentId')));
