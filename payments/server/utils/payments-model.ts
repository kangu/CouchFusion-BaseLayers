/** Payments know purchases by reference, never by products, courses, or browser prices. */
export class PaymentsError extends Error { constructor(public statusCode:number,message:string){super(message);} }
export type PaymentState='starting'|'requires-action'|'unknown'|'paid'|'review';
export interface PaymentPurchase { namespace:string; id:string; generation:number }
export interface PaymentBilling { firstName:string;lastName:string;email:string;phone:string;city:string;state:string;postalCode:string;details:string;country:number }
export interface PaymentInput { returnPath?:string;id:string;purchase:PaymentPurchase;amountMinor:number;currency:string;description:string;billing:PaymentBilling }
export interface PaymentDocument extends PaymentInput {
 _id:string;_rev?:string;type:'payment';provider:string;merchant:string;environment:string;
 state:PaymentState;providerId?:string;hostedUrl?:string;version:number;deliveredVersion:number;createdAt:string;updatedAt:string;
}
export interface PaymentNotification { id:string;providerId:string;amountMinor:number;currency:string;state:'paid'|'pending'|'review' }
export interface PaymentProvider {
 id:string;merchant:string;environment:string;
 start(input:PaymentInput):Promise<{providerId:string;hostedUrl:string}>;
 verify(raw:Buffer,token:string):PaymentNotification;
}
export interface PaymentsRepository {
 get(id:string):Promise<PaymentDocument|null>;
 save(doc:PaymentDocument):Promise<PaymentDocument>;
 pending():Promise<PaymentDocument[]>;
}
export function paymentMinorUnits(value:unknown):number {
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0||Math.abs(value*100-Math.round(value*100))>0.000001||!Number.isSafeInteger(Math.round(value*100)))throw new PaymentsError(422,'Invalid payment amount.');
 return Math.round(value*100);
}
