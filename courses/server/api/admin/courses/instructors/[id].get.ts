import { coursesHandler, coursesParam, coursesQuery, coursesEnrollmentParam } from '../../../../utils/courses-http';
export default coursesHandler('admin',false,async({event,service})=>({instructor:await service.get('instructors',coursesParam(event,'id'))}));
