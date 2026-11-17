import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../utils/courses-http';
export default coursesHandler('admin',false,async({event,service})=>({offering:await service.get('offerings',coursesParam(event,'id'))}));
