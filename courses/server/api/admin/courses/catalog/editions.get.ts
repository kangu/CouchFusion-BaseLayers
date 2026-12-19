import { coursesHandler, coursesQuery } from '../../../../utils/courses-http';
// Filtered, sorted and paged editions (course sessions) for the admin ledger.
export default coursesHandler('admin',false,({event,service})=>service.adminEditionsTable(coursesQuery(event)));
