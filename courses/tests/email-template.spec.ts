import { describe,it,expect,vi } from 'vitest';
import { renderEmailTemplate,queueIdempotentTemplateEmail } from '../../email/server/utils/idempotent-template-queue';
import { courseEmailTemplates } from '../../../apps/paleologu-com/email-templates/course-enrollment.mjs';
const request=vi.hoisted(()=>vi.fn());
vi.mock('#database/utils/couchdb',()=>({couchDBRequest:request}));
vi.stubGlobal('useRuntimeConfig',()=>({dbLoginPrefix:'test',couchUrl:'http://couch.test'}));
describe('course email templates',()=>{
 it('escapes values once, preserves literal dollar signs and rejects missing placeholders',()=>{
  expect(renderEmailTemplate('{{name}}',{name:'<img onerror="x"> & $&'})).toBe('&lt;img onerror=&quot;x&quot;&gt; &amp; $&amp;');
  expect(()=>renderEmailTemplate('{{missing}}',{})).toThrow();
  expect(renderEmailTemplate('{{name}}',{name:'Hello\r\nBcc: x'},false)).not.toMatch(/[\r\n]/);
 });
 it('renders all three seeded templates for gift/group/self with no unresolved tokens',()=>{
  const payload={courseTitle:'Platon <dialog>',offeringTitle:'Ediție',attendeeName:'Alice',status:'Confirmat',participation:'Cadou',giftMessage:'Bucură-te!',schedule:'1 ianuarie 2027',timezone:'Europe/Bucharest',accessNote:'Loc confirmat.',claimUrl:'https://example.test/cont/invitatie#token=abc',expiresAt:'21 noiembrie 2026'};
  for(const t of courseEmailTemplates){const html=renderEmailTemplate(t.html,payload);expect(html).not.toContain('{{');expect(html).toContain('Platon &lt;dialog&gt;');}
 });
 it('uses deterministic IDs on retry and accepts queue conflicts without overwriting deliveries',async()=>{
  request.mockImplementation(async(url:string,init:any)=>init?.method==='PUT'?new Response('',{status:409}):Response.json({subject:'{{name}}',html:'<p>{{name}}</p>'}));
  const input={templateName:'course-enrollment-organizer',to:'a@example.test',eventId:'offering:enrollment:1',payload:{name:'Alice'}};
  const a=await queueIdempotentTemplateEmail(input),b=await queueIdempotentTemplateEmail(input);
  expect(a.id).toBe(b.id);
  const c=await queueIdempotentTemplateEmail({...input,eventId:'offering:enrollment:2'});expect(c.id).not.toBe(a.id);
 });
});
