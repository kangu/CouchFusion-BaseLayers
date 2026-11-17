import { coursesHandler, coursesQuery } from '../../../utils/courses-http';
import { coursesAccountLookup } from '../../../utils/courses-accounts';
export default coursesHandler('admin',false,({event})=>coursesAccountLookup(coursesQuery(event)));
