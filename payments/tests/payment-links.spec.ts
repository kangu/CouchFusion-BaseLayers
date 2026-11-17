import { describe,it,expect,vi } from 'vitest';
import { createProductsPaymentLinks, type BookingPaymentTarget } from '../../products/server/utils/products-payment-links';
import { createProductsCheckoutService } from '../../products/server/utils/products-checkout';
import { createPaymentsService } from '../server/utils/payments-service';
import { PaymentsError } from '../server/utils/payments-model';
import { createCoursesService } from '../../courses/server/utils/courses-service';
import { CoursesError } from '../../courses/utils/courses';
import type { Offering } from '../../courses/utils/types';
class Store {
 docs=new Map<string,any>();seq=0;
 async get<T>(id:string):Promise<T|null>{return structuredClone(this.docs.get(id)??null);}
 async save<T extends {_id:string;_rev?:string}>(d:T):Promise<T>{if(d._rev!==this.docs.get(d._id)?._rev)throw new PaymentsError(409,'Conflict');const n={...structuredClone(d),_rev:`${++this.seq}-abc`};this.docs.set(d._id,n);return structuredClone(n);}
}
const billing={firstName:'Ana',lastName:'Test',email:'ana@example.invalid',phone:'0700000000',city:'București',state:'București',postalCode:'010101',details:'Test 1'};
async function setup(status='held',capacity=1){
 let now=Date.now();const store=new Store(),cstore=new Store();
 const courses=createCoursesService({get:(type,id)=>cstore.get(`${type}:${id}`),save:async d=>{try{return await cstore.save(d);}catch{throw new CoursesError(409,'Conflict');}},query:async()=>[]});
 const course=await courses.save('catalog',{title:'Course',status:'published',lessons:[]});
 let offering=await courses.save('offerings',{courseId:course.id,title:'Edition',status:'open',capacity,productId:'product',sessions:[{id:'s',title:'Session',startsAt:'2099-01-01T10:00:00Z',endsAt:'2099-01-01T11:00:00Z'}]}) as Offering;
 const added=await courses.adminEnrollment(offering.id,{_rev:offering._rev,userId:'buyer',attendeeName:'Ana',status,reason:'Manual registration'},'admin');offering=added.offering;const enrollment=added.enrollment!;
 const network=vi.fn(async()=>({providerId:'p1',hostedUrl:'https://secure.sandbox.netopia-payments.com/pay/test'}));
 const payments=createPaymentsService({get:id=>store.get(`payment:${id}`),save:d=>store.save(d),pending:async()=>[]},{id:'fake',merchant:'merchant',environment:'sandbox',start:network,verify:()=>{throw Error('unused');}});
 const checkout=createProductsCheckoutService({store,price:async()=>{throw Error('Manual quote must be frozen');},payments,reserve:(o,action,version)=>courses.fulfillGroup(o.offeringId,o.productId,o.attendees.map((e,i)=>({enrollmentId:o.existingEnrollments![i].id,expectedUpdatedAt:o.existingEnrollments![i].updatedAt,...e,userId:o.userId,reference:`${o.id}:${i}`,bookingId:o.bookingId,action,version})))});
 const target=async():Promise<BookingPaymentTarget>=>{const current=await courses.get<Offering>('offerings',offering.id);return {offeringId:offering.id,bookingId:enrollment.bookingId!,userId:enrollment.userId,enrollments:current.enrollments.filter(e=>e.bookingId===enrollment.bookingId).map(e=>({id:e.id,updatedAt:e.updatedAt,attendee:{attendeeName:e.attendeeName,guardianConfirmed:false,participation:e.participation??'self',attendeeEmail:e.attendeeEmail??'',giftMessage:e.giftMessage??''}})),productId:'product',title:'Course — Edition',unitAmountMinor:8000};};
 const links=createProductsPaymentLinks({store,secret:()=> 's'.repeat(40),bookingId:async()=>enrollment.bookingId!,target,start:(l,b)=>checkout.startBooking(l,b),payment:payments.get,clock:()=>now});
 const link=await links.create(offering.id,enrollment.id,{_rev:offering._rev,days:7},'admin');
 return {store,courses,offering,enrollment,network,payments,checkout,links,link,advance:(days:number)=>{now+=days*86400000;}};
}
describe('manual enrollment payment links',()=>{
 it.each(['held','active','requested'])('pays an existing %s enrollment without another seat or record',async status=>{
  const {links,link,courses,offering,enrollment,network,store,checkout}=await setup(status);
  const results=await Promise.allSettled([links.pay(link.id,link.token!,billing),links.pay(link.id,link.token!,billing)]);
  expect(results.some(r=>r.status==='fulfilled')).toBe(true);expect(network).toHaveBeenCalledTimes(1);
  const retry=await links.pay(link.id,link.token!,billing);expect(network).toHaveBeenCalledTimes(1);
  const held=await courses.get<Offering>('offerings',offering.id);expect(held.enrollments).toHaveLength(1);expect(held.enrollments[0].id).toBe(enrollment.id);expect(held.enrollments[0].source).toBe('manual');expect(held.bookings?.[0].payment.state).toBe('pending');
  expect(held.enrollments[0].status).toBe(status==='active'?'active':'held');
  const payment:any=await store.get(`payment:${retry.id}`);await store.save({...payment,state:'paid',version:1});
  await checkout.consume({...payment,state:'paid',version:1});await checkout.consume({...payment,state:'paid',version:1});
  expect((await courses.get<Offering>('offerings',offering.id)).enrollments.map(e=>e.status)).toEqual(['active']);
  expect((await links.status(link.id,link.token!)).fulfilled).toBe(true);
  expect(network.mock.calls[0][0].returnPath).toBe(`/plata/inscriere/${link.id}`);
 });
 it('charges all members of a booking once and prevents adding people after payment starts',async()=>{
  const {courses,offering,enrollment,links,network}=await setup('requested',3);
  const added=await courses.adminEnrollment(offering.id,{_rev:offering._rev,userId:'buyer',bookingId:enrollment.bookingId,attendeeName:'Guest',participation:'guest',status:'requested',reason:'Extra person'},'admin');
  const link=await links.create(offering.id,enrollment.id,{_rev:added.offering._rev,days:7},'admin');
  expect(link.amountMinor).toBe(16000);
  await links.pay(link.id,link.token!,billing);
  expect(network).toHaveBeenCalledTimes(1);
  const current=await courses.get<Offering>('offerings',offering.id);
  expect(current.enrollments.map(e=>e.status)).toEqual(['held','held']);expect(current.bookings).toHaveLength(1);
  await expect(courses.adminEnrollment(offering.id,{_rev:current._rev,userId:'buyer',bookingId:enrollment.bookingId,attendeeName:'Another',status:'requested',reason:'Extra'},'admin')).rejects.toMatchObject({statusCode:422});
 });
 it('denies tampered tokens and expired starts; renews without exposing billing',async()=>{
  const {links,link,advance,offering,enrollment,network}=await setup();
  await expect(links.status(link.id,'bad')).rejects.toMatchObject({statusCode:404});
  advance(8);expect((await links.status(link.id,link.token!)).state).toBe('expired');
  await expect(links.pay(link.id,link.token!,billing)).rejects.toMatchObject({statusCode:410});expect(network).not.toHaveBeenCalled();
  const renewed=await links.create(offering.id,enrollment.id,{_rev:offering._rev,days:7},'admin');
  expect(renewed.token).not.toBe(link.token);await expect(links.status(link.id,link.token!)).rejects.toMatchObject({statusCode:404});
  const view=await links.status(link.id,renewed.token!);expect(view).not.toHaveProperty('token');expect(view).not.toHaveProperty('attendee');expect(view).not.toHaveProperty('billing');
 });
 it('validates billing before locking and never accepts client prices',async()=>{
  const {links,link,network}=await setup();
  await expect(links.pay(link.id,link.token!,{})).rejects.toMatchObject({statusCode:422});expect((await links.status(link.id,link.token!)).state).toBe('open');expect(network).not.toHaveBeenCalled();
 });
 it('rejects changed enrollment before contacting payment provider',async()=>{
  const {links,link,courses,offering,enrollment,network}=await setup();
  await courses.adminEnrollment(offering.id,{_rev:offering._rev,attendeeName:'Changed',reason:'Correction'},'admin',enrollment.id);
  await expect(links.pay(link.id,link.token!,billing)).rejects.toMatchObject({statusCode:409});expect(network).not.toHaveBeenCalled();
 });
 it('does not oversell a requested enrollment when the last seat was taken',async()=>{
  const {links,link,courses,offering,network}=await setup('requested');
  await courses.adminEnrollment(offering.id,{_rev:offering._rev,userId:'other',attendeeName:'Other',status:'active',reason:'Registration'},'admin');
  await expect(links.pay(link.id,link.token!,billing)).rejects.toMatchObject({statusCode:409});expect(network).not.toHaveBeenCalled();
 });
 it('allows attendee corrections after payment without changing payment state or breaking reversal',async()=>{
  const {links,link,checkout,store,courses,offering,enrollment}=await setup();
  const result=await links.pay(link.id,link.token!,billing);
  let current=await courses.get<Offering>('offerings',offering.id);
  await expect(courses.adminEnrollment(offering.id,{_rev:current._rev,attendeeName:'Corrected',reason:'Correction'},'admin',enrollment.id)).rejects.toMatchObject({statusCode:409});
  const payment:any=await store.get(`payment:${result.id}`);await checkout.consume({...payment,state:'paid',version:1});
  current=await courses.get<Offering>('offerings',offering.id);
  const corrected=await courses.adminEnrollment(offering.id,{_rev:current._rev,attendeeName:'Corrected',reason:'Correction'},'admin',enrollment.id);
  expect(corrected.offering.bookings![0].payment.state).toBe('paid');
  await checkout.consume({...payment,state:'review',version:2});
  current=await courses.get<Offering>('offerings',offering.id);
  expect(current.enrollments[0].attendeeName).toBe('Corrected');expect(current.enrollments[0].status).toBe('revoked');
 });
 it('allows settlement after link expiry and revokes on reversal',async()=>{
  const {links,link,advance,store,checkout,courses,offering}=await setup();const result=await links.pay(link.id,link.token!,billing);advance(8);
  const p:any=await store.get(`payment:${result.id}`);await checkout.consume({...p,state:'paid',version:1});
  expect((await courses.get<Offering>('offerings',offering.id)).enrollments[0].status).toBe('active');
  await checkout.consume({...p,state:'review',version:2});
  expect((await courses.get<Offering>('offerings',offering.id)).enrollments[0].status).toBe('revoked');
 });
});
