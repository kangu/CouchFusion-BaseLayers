import {it,expect} from 'vitest';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {createNetopiaProvider} from '../server/utils/payments-netopia';
const keys=generateKeyPairSync('rsa',{modulusLength:2048});
const config={environment:'sandbox',apiKey:'test',posSignature:'pos',publicBaseUrl:'https://example.com',notificationPublicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString()};
const raw=Buffer.from(JSON.stringify({order:{orderID:'a'.repeat(64)},payment:{ntpID:'1',method:'card',status:5,amount:12.34,currency:'RON'}}));
function token(overrides:any={},header:any={alg:'RS512',typ:'JWT'}){
 const h=Buffer.from(JSON.stringify(header)).toString('base64url'),p=Buffer.from(JSON.stringify({iss:'NETOPIA Payments',aud:'pos',iat:Date.now()-1000,exp:Date.now()+60000,sub:createHash('sha512').update(raw).digest('base64'),...overrides})).toString('base64url');
 return `${h}.${p}.${sign('RSA-SHA512',Buffer.from(`${h}.${p}`),keys.privateKey).toString('base64url')}`;
}
it('enforces algorithm, issuer, merchant, signature, body hash and millisecond expiry',()=>{
 const provider=createNetopiaProvider(config);
 expect(provider.verify(raw,token()).amountMinor).toBe(1234);
 for(const override of [{iss:'other'},{aud:'other'},{exp:Date.now()-1},{iat:Date.now()+120000},{nbf:Date.now()+120000},{sub:'other'}])expect(()=>provider.verify(raw,token(override))).toThrow();
 expect(()=>provider.verify(raw,token({}, {alg:'HS512',typ:'JWT'}))).toThrow();
 const bad=token().split('.');bad[2]=Buffer.alloc(256).toString('base64url');expect(()=>provider.verify(raw,bad.join('.'))).toThrow();
});
it('rejects an external hosted destination and never follows provider redirects',async()=>{
 let options:any;
 const provider=createNetopiaProvider(config,async(_url,init)=>{options=init;return new Response(JSON.stringify({payment:{ntpID:'1',paymentURL:'https://attacker.example'}}));});
 await expect(provider.start({id:'a'.repeat(64),amountMinor:100,currency:'RON',purchase:{namespace:'test',id:'test',generation:1},description:'Test',billing:{} as any})).rejects.toThrow();expect(options.redirect).toBe('error');
});
