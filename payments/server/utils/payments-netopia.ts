import { createHash, createPublicKey, verify } from 'node:crypto';
import { PaymentsError, paymentMinorUnits, type PaymentProvider, type PaymentBilling } from './payments-model';
export interface NetopiaConfig {environment:string;apiKey:string;posSignature:string;notificationPublicKey:string;publicBaseUrl:string}
const endpoint='https://secure.sandbox.netopia-payments.com';
export function netopiaReadiness(config:NetopiaConfig){
 const missing=['apiKey','posSignature','notificationPublicKey','publicBaseUrl'].filter(k=>!config[k as keyof NetopiaConfig]);
 if(config.environment!=='sandbox')missing.push('sandbox environment');
 try{const u=new URL(config.publicBaseUrl);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')missing.push('public HTTPS origin');}catch{missing.push('public HTTPS origin');}
 try{if(createPublicKey(config.notificationPublicKey).asymmetricKeyType!=='rsa')missing.push('RSA public key');}catch{missing.push('RSA public key');}
 return {ready:missing.length===0,missing};
}
export function createNetopiaProvider(config:NetopiaConfig,transport:typeof fetch=fetch):PaymentProvider {
 const ready=()=>{if(!netopiaReadiness(config).ready)throw new PaymentsError(503,'NETOPIA sandbox is not configured.');};
 return {
  id:'netopia',merchant:config.posSignature,environment:config.environment,
  async start(input){
   ready();
   const origin=new URL(config.publicBaseUrl).origin;
   const res=await transport(`${endpoint}/payment/card/start`,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json',Authorization:config.apiKey},body:JSON.stringify({
    config:{emailTemplate:'',notifyUrl:`${origin}/api/payments/v1/webhooks/netopia`,redirectUrl:`${origin}${input.returnPath&&/^\/plata\/inscriere\/[a-f0-9]{64}$/.test(input.returnPath)?input.returnPath:`/cont/plata/${input.id}`}`,language:'ro'},
    payment:{options:{installments:0,bonus:0},instrument:{type:'card'},data:{}},
    order:{ntpID:'',posSignature:config.posSignature,orderID:input.id,description:input.description,dateTime:new Date().toISOString(),amount:input.amountMinor/100,currency:input.currency,billing:input.billing,installments:{selected:0}},
   })});
   if(!res.ok)throw new PaymentsError(502,'Payment initiation needs reconciliation.');
   // Do not retain tokens, card data, or the unfiltered provider response.
   const reader=res.body?.getReader();if(!reader)throw new PaymentsError(502,'Empty provider response.');
   const chunks:Uint8Array[]=[];let size=0;
   try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>65536)throw new PaymentsError(502,'Provider response too large.');chunks.push(part.value);}}finally{await reader.cancel();}
   const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));const payment=data?.payment;
   if(typeof payment?.ntpID!=='string'||!payment.ntpID||payment.ntpID.length>200)throw new PaymentsError(502,'Invalid provider response.');
   const url=new URL(payment.paymentURL);
   if(url.protocol!=='https:'||url.hostname!=='secure.sandbox.netopia-payments.com'||url.port||url.username||url.password)throw new PaymentsError(502,'Invalid payment destination.');
   return {providerId:payment.ntpID,hostedUrl:url.href};
  },
  verify(raw,token){
   ready();
   try {
    if(raw.length>65536||token.length>16384)throw Error();
    const parts=token.split('.');if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p)))throw Error();
    const header=JSON.parse(Buffer.from(parts[0],'base64url').toString());
    if(header.alg!=='RS512'||header.typ!=='JWT'||header.crit)throw Error();
    if(!verify('RSA-SHA512',Buffer.from(`${parts[0]}.${parts[1]}`),config.notificationPublicKey,Buffer.from(parts[2],'base64url')))throw Error();
    const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString());
    // NETOPIA uses millisecond NumericDates (official PHP SDK sets time()*1000).
    const now=Date.now();
    if(claims.iss!=='NETOPIA Payments'||!(Array.isArray(claims.aud)?claims.aud:[claims.aud]).includes(config.posSignature))throw Error();
    if(!Number.isFinite(claims.exp)||claims.exp<=now||!Number.isFinite(claims.iat)||claims.iat>now+30000||claims.exp<claims.iat)throw Error();
    if(claims.nbf!==undefined&&(!Number.isFinite(claims.nbf)||claims.nbf>now+30000))throw Error();
    if(claims.sub!==createHash('sha512').update(raw).digest('base64'))throw Error();
    const data=JSON.parse(raw.toString('utf8')),p=data.payment,id=data.order?.orderID;
    if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)||typeof p?.ntpID!=='string'||!p.ntpID||p.ntpID.length>200||p.method!=='card'||p.currency!=='RON'||!Number.isInteger(p.status))throw Error();
    return {id,providerId:p.ntpID,amountMinor:paymentMinorUnits(p.amount),currency:p.currency,state:[3,5].includes(p.status)?'paid':[1,2,6,14,15].includes(p.status)?'pending':'review'};
   }catch{throw new PaymentsError(401,'Invalid payment notification.');}
  },
 };
}
export function normalizePaymentBilling(raw:unknown):PaymentBilling {
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new PaymentsError(422,'Billing information required.');
 const r=raw as Record<string,unknown>,out:Record<string,string|number>={country:642};
 const keys=['firstName','lastName','email','phone','city','state','postalCode','details'];
 if(Object.keys(r).some(k=>!keys.includes(k)&&k!=='country')||r.country!==undefined&&r.country!==642)throw new PaymentsError(422,'Romanian billing details required.');
 for(const k of keys){if(typeof r[k]!=='string'||!(r[k] as string).trim()||(r[k] as string).length>254)throw new PaymentsError(422,`Billing ${k} is required.`);out[k]=(r[k] as string).trim();}
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(out.email)))throw new PaymentsError(422,'Valid billing email required.');
 return out as unknown as PaymentBilling;
}
