import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../utils/courses-http';
export default coursesHandler('admin',false,async({event,service})=>({course:await service.get('catalog',coursesParam(event,'id'))}));
