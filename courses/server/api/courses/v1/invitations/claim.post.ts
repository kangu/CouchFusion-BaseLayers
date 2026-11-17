import { coursesHandler } from '../../../../utils/courses-http';
import { coursesRecord, CoursesError } from '../../../../../utils/courses';
export default coursesHandler('user', true, ({service,userId,body}) => {
  const value=coursesRecord(body);
  if(Object.keys(value).some(k=>k!=='token'))throw new CoursesError(422,'Unexpected claim field.');
  return service.claim(value.token,userId);
});
