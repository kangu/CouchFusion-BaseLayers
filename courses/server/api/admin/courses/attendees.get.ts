import { coursesHandler, coursesQuery } from '../../../utils/courses-http';
export default coursesHandler('admin',false,({event,service})=>service.attendeeDirectory(coursesQuery(event)));
