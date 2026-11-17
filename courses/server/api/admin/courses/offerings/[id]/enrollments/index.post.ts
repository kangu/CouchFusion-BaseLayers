import { requireCoursesAccount } from '../../../../../../utils/courses-accounts';
import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../../../utils/courses-http';
export default coursesHandler('admin',true,async({event,service,body,userId})=>{if(body?.userId)await requireCoursesAccount(body.userId);return service.adminEnrollment(coursesParam(event,'id'),body,userId);});
