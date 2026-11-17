import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../utils/courses-http';
export default coursesHandler('admin',true,async({event,service,body})=>({offering:await service.save('offerings',body,coursesParam(event,'id'))}));
