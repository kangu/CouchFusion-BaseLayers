import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../utils/courses-http';
export default coursesHandler('admin',true,async({service,body})=>({offering:await service.save('offerings',body)}));
