import { PaymentsError, type PaymentDocument, type PaymentInput, type PaymentProvider, type PaymentsRepository } from './payments-model';
export function createPaymentsService(repo:PaymentsRepository,provider:PaymentProvider){
 async function mutate(id:string,change:(doc:PaymentDocument)=>PaymentDocument){
  for(let i=0;i<8;i++){
   const old=await repo.get(id);if(!old)throw new PaymentsError(404,'Payment not found.');
   const next=change(old);if(next===old)return old;
   try{return await repo.save({...next,updatedAt:new Date().toISOString()});}catch(e){if(!(e instanceof PaymentsError)||e.statusCode!==409||i===7)throw e;}
  }throw new PaymentsError(409,'Payment changed; retry.');
 }
 return {
  get:repo.get.bind(repo),
  async start(input:PaymentInput){
   if(!/^[a-f0-9]{64}$/.test(input.id)||!Number.isSafeInteger(input.amountMinor)||input.amountMinor<1||input.currency!=='RON')throw new PaymentsError(422,'Invalid trusted payment input.');
   const validate=(d:PaymentDocument)=>{
    if(d.amountMinor!==input.amountMinor||d.currency!==input.currency||JSON.stringify(d.purchase)!==JSON.stringify(input.purchase)||d.provider!==provider.id||d.environment!==provider.environment||d.merchant!==provider.merchant)throw new PaymentsError(409,'Payment identity mismatch.');
    return d;
   };
   const existing=await repo.get(input.id);if(existing)return validate(existing);
   const now=new Date().toISOString();let doc:PaymentDocument;
   try{doc=await repo.save({...input,_id:`payment:${input.id}`,type:'payment',provider:provider.id,environment:provider.environment,merchant:provider.merchant,state:'starting',version:0,deliveredVersion:0,createdAt:now,updatedAt:now});}
   catch(e){if(e instanceof PaymentsError&&e.statusCode===409){const d=await repo.get(input.id);if(d)return validate(d);}throw e;}
   // Only the winner of the initial CAS may perform network I/O. Never retry an ambiguous start.
   try{
    const result=await provider.start(input);
    return await mutate(input.id,d=>{
     if(d.providerId&&d.providerId!==result.providerId)throw new PaymentsError(409,'Provider transaction mismatch.');
     return {...d,...result,state:d.state==='starting'||d.state==='unknown'?'requires-action':d.state};
    });
   }catch{
    return mutate(input.id,d=>d.state==='starting'?{...d,state:'unknown'}:d);
   }
  },
  async notify(raw:Buffer,token:string){
   const n=provider.verify(raw,token);
   return mutate(n.id,d=>{
    if(d.provider!==provider.id||d.merchant!==provider.merchant||d.environment!==provider.environment||d.amountMinor!==n.amountMinor||d.currency!==n.currency||d.providerId&&d.providerId!==n.providerId)throw new PaymentsError(409,'Payment notification mismatch.');
    // Review is sticky: late success cannot automatically regrant refunded/disputed access.
    const state=n.state==='pending'?d.state:d.state==='review'?'review':n.state;
    if(state===d.state&&d.providerId===n.providerId)return d;
    const changed=state!==d.state&&(state==='paid'||state==='review');
    return {...d,state,providerId:n.providerId,version:d.version+(changed?1:0)};
   });
  },
  async deliver(id:string,consume:(d:PaymentDocument)=>Promise<void>){
   const doc=await repo.get(id);if(!doc||doc.version<=doc.deliveredVersion)return;
   await consume(doc);
   await mutate(id,d=>({...d,deliveredVersion:Math.max(d.deliveredVersion,doc.version)}));
  },
  async drain(consume:(d:PaymentDocument)=>Promise<void>){
   for(const d of await repo.pending())try{await this.deliver(d.id,consume);}catch{/* Durable outbox remains pending; never log personal/provider data. */}
  },
 };
}
