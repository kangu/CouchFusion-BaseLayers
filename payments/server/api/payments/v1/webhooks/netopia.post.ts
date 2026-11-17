import { createError, defineEventHandler, getHeader, setHeader } from 'h3';
import { getPaymentsService, deliverPaymentsEvents } from '../../../../utils/payments-runtime';
import { PaymentsError } from '../../../../utils/payments-model';
export default defineEventHandler(async event=>{
 setHeader(event,'cache-control','no-store');
 try{
  if(getHeader(event,'content-type')?.split(';')[0].trim()!=='application/json')throw new PaymentsError(415,'JSON required.');
  if(Number(getHeader(event,'content-length')||0)>65536)throw new PaymentsError(413,'Notification too large.');
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of event.node.req){const b=Buffer.from(chunk);size+=b.length;if(size>65536)throw new PaymentsError(413,'Notification too large.');chunks.push(b);}
  const payment=await getPaymentsService().notify(Buffer.concat(chunks),getHeader(event,'verification-token')||'');
  // Financial state and outbox are durable before acknowledging; downstream failures retry locally.
  await deliverPaymentsEvents(payment.id).catch(()=>{});
  return {errorType:0,errorCode:null,errorMessage:''};
 }catch(e){throw createError({statusCode:e instanceof PaymentsError?e.statusCode:503,statusMessage:e instanceof PaymentsError?e.message:'Payment notification unavailable.'});}
});
