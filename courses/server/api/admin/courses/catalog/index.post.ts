import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../utils/courses-http';
export default coursesHandler('admin',true,async({service,body})=>({course:await service.save('catalog',body)}));
