import { describe,it,expect,vi } from 'vitest';
import { createHash,generateKeyPairSync,sign } from 'node:crypto';
import { createNetopiaProvider } from '../server/utils/payments-netopia';
import { createPaymentsService } from '../server/utils/payments-service';
import { PaymentsError,type PaymentDocument } from '../server/utils/payments-model';
import { createProductsCheckoutService,productsCoursePrice } from '../../products/server/utils/products-checkout';
import { createCoursesService } from '../../courses/server/utils/courses-service';
import { CoursesError } from '../../courses/utils/courses';
import type { Offering } from '../../courses/utils/types';
const keys=generateKeyPairSync('rsa',{modulusLength:2048});
const config={environment:'sandbox',apiKey:'test-key',posSignature:'test-pos',notificationPublicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString(),publicBaseUrl:'https://courses.example.com'};
function signed(id:string,status=5,amount=240){
 const raw=Buffer.from(JSON.stringify({order:{orderID:id},payment:{ntpID:'ntp-1',method:'card',status,amount,currency:'RON'}}));
 const h=Buffer.from(JSON.stringify({typ:'JWT',alg:'RS512'})).toString('base64url');
 const p=Buffer.from(JSON.stringify({iss:'NETOPIA Payments',aud:[config.posSignature],iat:Date.now()-1000,exp:Date.now()+60000,sub:createHash('sha512').update(raw).digest('base64')})).toString('base64url');
 return {raw,token:`${h}.${p}.${sign('RSA-SHA512',Buffer.from(`${h}.${p}`),keys.privateKey).toString('base64url')}`};
}
class Store {
 docs=new Map<string,any>();
 async get<T>(id:string):Promise<T|null>{return structuredClone(this.docs.get(id)??null);}
 async save<T extends {_id:string;_rev?:string}>(d:T):Promise<T>{const old=this.docs.get(d._id);if(d._rev!==old?._rev)throw new PaymentsError(409,'Conflict');const next={...structuredClone(d),_rev:String(Number(old?._rev||0)+1)};this.docs.set(d._id,next);return structuredClone(next);}
 async pending(){return [...this.docs.values()].filter(d=>d.type==='payment'&&d.version>d.deliveredVersion).map(d=>structuredClone(d));}
}
async function setup(capacity=3,transport?:any){
 const store=new Store(),cstore=new Store();
 const courses=createCoursesService({get:(type,id)=>cstore.get(`${type}:${id}`),save:async d=>{try{return await cstore.save(d);}catch(e){if(e instanceof PaymentsError)throw new CoursesError(e.statusCode,e.message);throw e;}},query:async()=>[]});
 const course=await courses.save('catalog',{title:'Philosophy',status:'published',lessons:[]});
 const offering=await courses.save('offerings',{courseId:course.id,title:'Winter',status:'open',capacity,productId:'paid-course',sessions:[{id:'session',title:'Session',startsAt:'2099-01-01T10:00:00Z',endsAt:'2099-01-01T11:00:00Z'}]}) as Offering;
 const network=transport??vi.fn(async()=>new Response(JSON.stringify({payment:{ntpID:'ntp-1',paymentURL:'https://secure.sandbox.netopia-payments.com/pay/test'}})));
 const provider=createNetopiaProvider(config,network),payments=createPaymentsService({get:id=>store.get(`payment:${id}`),save:d=>store.save(d),pending:()=>store.pending()},provider);
 const checkout=createProductsCheckoutService({store,price:async()=>({productId:'paid-course',title:'Philosophy',unitAmountMinor:8000}),payments,reserve:(o,action,version)=>courses.fulfillGroup(o.offeringId,o.productId,o.attendees.map((e,i)=>({...e,userId:o.userId,bookingId:o.bookingId,reference:`${o.id}:${i}`,action,version})))});
 return {store,courses,offering,checkout,payments,provider,network};
}
const body={bookingId:'booking-1234',expectedAmountMinor:24000,billing:{firstName:'Ana',lastName:'Test',email:'ana@example.invalid',phone:'0700000000',city:'București',state:'București',postalCode:'010101',details:'Test 1'},attendees:[{attendeeName:'Ana',participation:'self'},{attendeeName:'Gift',participation:'gift',attendeeEmail:'gift@example.invalid',giftMessage:'Enjoy!'},{attendeeName:'Guest',participation:'guest',attendeeEmail:'guest@example.invalid'}]};
describe('NETOPIA course happy path',()=>{
 it('prices a group, holds seats, verifies callback and confirms exactly once',async()=>{
  const {checkout,payments,courses,offering,network,store}=await setup();
  const result=await checkout.start(offering.id,body,'buyer');
  expect(result.state).toBe('requires-action');expect(network).toHaveBeenCalledTimes(1);
  const sent=JSON.parse(network.mock.calls[0][1].body);expect(sent.order.amount).toBe(240);expect(sent.payment.instrument).toEqual({type:'card'});
  expect((await courses.get<Offering>('offerings',offering.id)).enrollments.map(e=>e.status)).toEqual(['held','held','held']);
  await checkout.start(offering.id,body,'buyer');expect(network).toHaveBeenCalledTimes(1);
  const n=signed(result.id);await payments.notify(n.raw,n.token);
  expect((await checkout.status(result.id,'buyer')).fulfilled).toBe(false);
  await payments.drain(checkout.consume);await payments.notify(n.raw,n.token);await payments.drain(checkout.consume);
  const o=await courses.get<Offering>('offerings',offering.id);
  expect(o.enrollments.map(e=>e.status)).toEqual(['active','active','active']);expect(o.enrollments[1].giftMessage).toBe('Enjoy!');expect(o.enrollments[2].attendeeEmail).toBe('guest@example.invalid');
  expect((await checkout.status(result.id,'buyer')).fulfilled).toBe(true);expect(await store.pending()).toHaveLength(0);
  await expect(checkout.status(result.id,'other')).rejects.toMatchObject({statusCode:404});
 });
 it('claims only one provider start under concurrent browser submissions',async()=>{
  const {checkout,offering,network,courses}=await setup();
  await Promise.all([checkout.start(offering.id,body,'buyer'),checkout.start(offering.id,body,'buyer')]);
  expect(network).toHaveBeenCalledTimes(1);expect((await courses.get<Offering>('offerings',offering.id)).enrollments).toHaveLength(3);
 });
 it('rolls back the entire in-memory seat mutation on insufficient capacity',async()=>{
  const {checkout,offering,courses,network}=await setup(2);
  await expect(checkout.start(offering.id,body,'buyer')).rejects.toMatchObject({statusCode:409});
  expect((await courses.get<Offering>('offerings',offering.id)).enrollments).toHaveLength(0);expect(network).not.toHaveBeenCalled();
 });
 it('rejects tampering, price injection and changed idempotent payloads',async()=>{
  const {checkout,offering,payments,provider}=await setup();
  await expect(checkout.start(offering.id,{...body,expectedAmountMinor:1},'buyer')).rejects.toMatchObject({statusCode:409});
  await expect(checkout.start(offering.id,{...body,amount:1},'buyer')).rejects.toMatchObject({statusCode:422});
  const r=await checkout.start(offering.id,body,'buyer');
  await expect(checkout.start(offering.id,{...body,billing:{...body.billing,city:'Other'}},'buyer')).rejects.toMatchObject({statusCode:409});
  const n=signed(r.id);expect(()=>provider.verify(Buffer.concat([n.raw,Buffer.from(' ')]),n.token)).toThrow();
  const wrong=signed(r.id,5,1);await expect(payments.notify(wrong.raw,wrong.token)).rejects.toMatchObject({statusCode:409});
 });
 it('retains outbox across fulfillment failure and ignores pending regressions',async()=>{
  const {checkout,offering,payments,store}=await setup();const r=await checkout.start(offering.id,body,'buyer');const n=signed(r.id);
  await payments.notify(n.raw,n.token);await payments.drain(async()=>{throw Error('offline');});expect(await store.pending()).toHaveLength(1);
  const pending=signed(r.id,6);await payments.notify(pending.raw,pending.token);expect((await payments.get(r.id))?.state).toBe('paid');
  await payments.drain(checkout.consume);expect((await checkout.status(r.id,'buyer')).fulfilled).toBe(true);
 });
 it('never retries an uncertain start; a verified callback can recover it',async()=>{
  const network=vi.fn(async()=>{throw Error('timeout');});const {checkout,offering,payments}=await setup(3,network);
  const r=await checkout.start(offering.id,body,'buyer');expect(r.state).toBe('unknown');await checkout.start(offering.id,body,'buyer');expect(network).toHaveBeenCalledTimes(1);
  const n=signed(r.id);await payments.notify(n.raw,n.token);await payments.drain(checkout.consume);expect((await checkout.status(r.id,'buyer')).fulfilled).toBe(true);
 });
 it('fences late paid callbacks after a reversal and revokes access',async()=>{
  const {checkout,offering,payments,courses}=await setup();const r=await checkout.start(offering.id,body,'buyer');
  for(const status of [5,8,5]){const n=signed(r.id,status);await payments.notify(n.raw,n.token);await payments.drain(checkout.consume);}
  expect((await checkout.status(r.id,'buyer')).state).toBe('review');expect((await courses.get<Offering>('offerings',offering.id)).enrollments.every(e=>e.status==='revoked')).toBe(true);
 });
 it('rejects unconfigured/live adapters and unsuitable products',async()=>{
  await expect(createNetopiaProvider({...config,environment:'live'}).start({} as any)).rejects.toMatchObject({statusCode:503});
  expect(()=>productsCoursePrice({status:'draft'} as any,'RON')).toThrow();
  expect(productsCoursePrice({status:'published',productType:'simple',manageStock:false,stockStatus:'instock',regularPrice:80,salePrice:null} as any,'RON')).toBe(8000);
 });
});
