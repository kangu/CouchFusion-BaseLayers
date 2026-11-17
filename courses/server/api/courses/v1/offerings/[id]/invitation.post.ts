import { coursesHandler, coursesParam } from '../../../../../utils/courses-http';
import { coursesId, coursesRecord, CoursesError } from '../../../../../../utils/courses';
export default coursesHandler('user', true, ({service,event,userId,body}) => {
  const value=coursesRecord(body);
  if(Object.keys(value).some(k=>!['enrollmentId','renew'].includes(k)) || value.renew!==undefined&&typeof value.renew!=='boolean')throw new CoursesError(422,'Invalid invitation fields.');
  return service.invite(coursesParam(event,'id'),coursesId(value.enrollmentId),userId,value.renew===true);
});
