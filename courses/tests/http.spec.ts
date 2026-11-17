import { beforeAll,afterAll,describe,it,expect,vi } from 'vitest';
import { createApp,createRouter,toNodeListener } from 'h3';
import { createServer,type Server } from 'node:http';
import { coursesHandler,coursesParam } from '../server/utils/courses-http';
vi.mock('#database/utils/couchdb',()=>({getSession:async({authSessionCookie}:any)=>authSessionCookie==='admin'?{userCtx:{name:'admin',roles:['admin']}}:authSessionCookie==='user'?{userCtx:{name:'alice',roles:[]}}:null,couchDBRequest:vi.fn()}));
vi.stubGlobal('useRuntimeConfig',()=>({dbLoginPrefix:'courses-test',courses:{allowedOrigins:''}}));
let server:Server,base:string;
beforeAll(async()=>{
 const router=createRouter();
 router.get('/admin',coursesHandler('admin',false,({userId})=>({userId})));
 router.post('/write',coursesHandler('user',true,({body,userId})=>({body,userId})));
 const app=createApp();app.use(router);server=createServer(toNodeListener(app));await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(()=>new Promise<void>(r=>server.close(()=>r())));
describe('course HTTP boundary',()=>{
 it('hides admin routes from anonymous and nonadmin identities',async()=>{
  expect((await fetch(base+'/admin')).status).toBe(404);
  expect((await fetch(base+'/admin',{headers:{cookie:'AuthSession=user'}})).status).toBe(404);
  const res=await fetch(base+'/admin',{headers:{cookie:'AuthSession=admin'}});
  expect(res.status).toBe(200);expect(res.headers.get('cache-control')).toBe('no-store');
 });
 it('rejects unauthenticated, cross-origin and non-json writes',async()=>{
  expect((await fetch(base+'/write',{method:'POST'})).status).toBe(401);
  expect((await fetch(base+'/write',{method:'POST',headers:{cookie:'AuthSession=user',origin:'https://evil.example','content-type':'application/json'},body:'{}'})).status).toBe(403);
  expect((await fetch(base+'/write',{method:'POST',headers:{cookie:'AuthSession=user',origin:base},body:'{}'})).status).toBe(415);
 });
 it('accepts same-origin JSON and bounds streamed bodies',async()=>{
  const headers={cookie:'AuthSession=user',origin:base,'content-type':'application/json'};
  const res=await fetch(base+'/write',{method:'POST',headers,body:'{"name":"test"}'});
  expect(res.status).toBe(200);expect(await res.json()).toEqual({body:{name:'test'},userId:'alice'});
  expect((await fetch(base+'/write',{method:'POST',headers,body:JSON.stringify({x:'a'.repeat(270000)})})).status).toBe(413);
  expect((await fetch(base+'/write',{method:'POST',headers,body:'{bad'})).status).toBe(400);
 });
});
