import { readBoundedBody } from '#database/http-body';
import { createError, defineEventHandler, getHeader, setHeader } from '#database/http';
import { getPaymentsService, deliverPaymentsEvents } from '../../../../utils/payments-runtime';
import { PaymentsError } from '../../../../utils/payments-model';
export default defineEventHandler(async event=>{
 setHeader(event,'cache-control','no-store');
 try{
  if(getHeader(event,'content-type')?.split(';')[0].trim()!=='application/json')throw new PaymentsError(415,'JSON required.');
  const body=await readBoundedBody(event,65536,()=>new PaymentsError(413,'Notification too large.'));
  const payment=await getPaymentsService().notify(body,getHeader(event,'verification-token')||'');
  // Financial state and outbox are durable before acknowledging; downstream failures retry locally.
  await deliverPaymentsEvents(payment.id).catch(()=>{});
  return {errorType:0,errorCode:null,errorMessage:''};
 }catch(e){throw createError({statusCode:e instanceof PaymentsError?e.statusCode:503,statusMessage:e instanceof PaymentsError?e.message:'Payment notification unavailable.'});}
});
