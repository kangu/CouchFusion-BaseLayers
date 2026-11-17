import { coursesHandler, coursesParam, coursesQuery } from '../../../../../utils/courses-http';
export default coursesHandler('admin',false,({event,service})=>service.rosterEditions(coursesParam(event,'id'),coursesQuery(event)));
