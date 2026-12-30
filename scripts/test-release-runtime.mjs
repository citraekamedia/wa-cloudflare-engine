// Run after npm run build. Full bundled Worker, synthetic token and isolated
// SQLite Durable Object. No WhatsApp socket, Gemini key or remote deployment.
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const token='synthetic-local-token-only-for-regression-tests';
const dist=path.resolve('dist'),wasm=fs.readdirSync(dist).find(x=>x.endsWith('-nosimd.wasm'));
assert.ok(wasm,'Run npm run build before the runtime smoke');
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{
 name:'release-runtime-test',modules:[{type:'ESModule',path:path.join(dist,'index.js')},{type:'CompiledWasm',path:path.join(dist,wasm)}],modulesRoot:dist,
 compatibilityDate:'2026-12-01',compatibilityFlags:['nodejs_compat'],
 durableObjects:{SESSION:{className:'WhatsAppSession',useSQLite:true}},
 bindings:{API_TOKEN:token},
 outboundService:async()=>{throw Error('Unexpected outbound request in offline smoke')}
}]}));
try{
 const req=async(endpoint,{method='GET',body,auth=true,status=200}={})=>{
  const response=await mf.dispatchFetch('http://example.test'+endpoint,{method,headers:{...(auth?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal(response.status,status,endpoint);
  return response;
 };
 const get=async(endpoint,options)=> (await req(endpoint,options)).json();
 assert.equal((await get('/health',{auth:false})).version,'0.9.6');
 await req('/status',{auth:false,status:401});
 await req('/__internal/watchdog',{method:'POST',status:404});
 const s=await get('/status');assert.equal(s.backendVersion,'0.9.6');assert.equal(s.status,'offline');
 assert.equal(s.runtimeSavings.incomingAccepted,0);assert.equal(s.runtimeSavings.authWritesAvoided,0);
 assert.equal((await get('/api/v1/overview')).status.runtimeSavings.incomingDuplicates,0);
 assert.match(await(await req('/',{auth:false})).text(),/Efisiensi Cloudflare/);
 const probe=await get('/probe');assert.equal(probe.crypto,true);assert.equal(probe.storage,true);
 assert.deepEqual((await get('/api/v1/invoices')).items,[]);
 const cfg={enabled:true,adminPhone:'6281234567890',onFallback:true,onOrder:true,onPayment:true,pauseOnOrder:false,pauseOnPayment:true};
 await get('/api/v1/handoff-settings',{method:'PUT',body:cfg});
 assert.deepEqual(await get('/api/v1/handoff-settings'),cfg);
 const handoff=await get('/api/v1/handoff-settings/test',{method:'POST',body:{}});
 assert.deepEqual(handoff,{state:'not_sent',reason:'offline'});
 await req('/api/v1/handoff-settings/test',{method:'POST',body:{},status:429});
 await req('/send',{method:'POST',body:{phone:'6281234567890',text:'local synthetic test'},status:409});
 assert.deepEqual((await get('/api/v1/handoffs')).items,[]);
 // CRM uses the same authenticated SQLite Durable Object and existing records.
 await req('/api/v1/crm/customers',{auth:false,status:401});
 assert.match(await(await req('/',{auth:false})).text(),/Smart CRM/);
 const crm='/api/v1/crm/',defaults=await get(crm+'settings');
 assert.equal(defaults.askName,false);assert.equal(defaults.autoStage,true);assert.equal(defaults.saveOutgoing,false);
 const updated={...defaults,askName:true};await get(crm+'settings',{method:'PUT',body:updated});assert.deepEqual(await get(crm+'settings'),updated);
 const contact=await get(crm+'customers',{method:'POST',body:{phone:'6281234567890',name:'Uji CRM'},status:201});assert.equal(contact.crm.stage,'prospect');
 const profile=crm+'customers/'+contact.id;await req(crm+'customers',{method:'POST',body:{phone:'6281234567890'},status:409});
 const saved=await get(profile,{method:'PUT',body:{tags:['VIP'],notes:'Local only',stage:'negotiation',stageLocked:true}});assert.equal(saved.crm.stage,'negotiation');assert.deepEqual((await get(profile)).crm.tags,['VIP']);
 assert.equal((await get(crm+'customers?stage=negotiation&tag=vip')).items.length,1);
 assert.deepEqual((await get(crm+'history/'+contact.id)).items,[]);
 assert.deepEqual((await get(crm+'history/'+contact.id+'?direction=out')).items,[]);
 assert.deepEqual((await get(crm+'orders/'+contact.id)).items,[]);
 await req(profile,{method:'PUT',body:{stage:'invalid'},status:400});
 const fu='/api/v1/followup/';
 await req(fu+'settings',{auth:false,status:401});
 assert.match(await(await req('/',{auth:false})).text(),/Follow-Up &amp; Automation/);
 const fcfg=await get(fu+'settings');assert.equal(fcfg.enabled,false);assert.equal(fcfg.dailyLimit,10);
 assert.deepEqual((await get(fu+'queue')).items,[]);
 const same=await get(fu+'settings',{method:'PUT',body:fcfg});assert.equal(same.cleared,0);assert.equal(same.settings.revision,fcfg.revision);
 const fenabled={...fcfg,enabled:true,dailyLimit:5};
 const fsave=await get(fu+'settings',{method:'PUT',body:fenabled});assert.equal(fsave.settings.enabled,true);assert.equal((await get(fu+'settings')).dailyLimit,5);
 await req(fu+'settings',{method:'PUT',body:{...fenabled,dailyLimit:31},status:400});
 const fcontact=await get(fu+'contacts/'+contact.id);assert.equal(fcontact.eligibleRecipient,false);assert.equal(fcontact.consentActive,false);
 await req(fu+'contacts/'+contact.id,{method:'PUT',body:{status:'granted',confirm:true,note:'Synthetic'},status:409});
 await req(fu+'schedule/'+contact.id,{method:'POST',body:{},status:409});
 assert.equal((await get(fu+'cancel/'+contact.id,{method:'POST',body:{}})).cancelled,false);
 assert.deepEqual((await get(fu+'history')).items,[]);
 await req(fu+'run',{method:'POST',body:{},status:404});
 const mod='/api/v1/business-module',products='/api/v1/products',knowledge='/api/v1/knowledge';
 await req(mod,{auth:false,status:401});
 assert.deepEqual(await get(mod),{activeModule:'digital',revision:0});
 assert.match(await(await req('/',{auth:false})).text(),/Katalog &amp; Modul/);
 const ebook=await get(products,{method:'POST',body:{name:'Ebook synthetic',price:25000,stock:3},status:201});
 await get(knowledge,{method:'PUT',body:{items:[{question:'FAQ digital',answer:'Synthetic'}],revision:0}});
 await req(mod,{method:'PUT',body:{activeModule:'bad'},status:400});
 const property=await get(mod,{method:'PUT',body:{activeModule:'property'}});
 assert.equal(property.settings.revision,1);assert.equal(property.followupDisabled,true);
 assert.equal((await get(fu+'settings')).enabled,false);
 assert.deepEqual((await get(products)).items,[]);
 const house=await get(products,{method:'POST',body:{name:'Rumah synthetic',priceMode:'from',price:3000000000,details:{location:'Synthetic'}},status:201});
 assert.equal(house.module,'property');assert.equal((await get(products)).items[0].id,house.id);
 assert.equal((await get(products+'?module=digital')).items[0].id,ebook.id);
 assert.deepEqual((await get(knowledge)).items,[]);
 await req(knowledge,{method:'PUT',body:{items:[],revision:0},status:409});
 await req('/api/v1/carts/'+contact.id,{method:'PUT',body:{items:[{productId:house.id,quantity:1}]},status:409});
 assert.deepEqual((await get('/api/v1/inquiries')).items,[]);
 await get(mod,{method:'PUT',body:{activeModule:'digital'}});
 assert.equal((await get(products)).items[0].id,ebook.id);
 assert.equal((await get(knowledge)).items[0].question,'FAQ digital');

 console.log('Full-worker local smoke passed: versions, auth, runtime, CRM, follow-up settings, consent and unsendable contact guards, queues, history, offline send and module isolation. No external sends.');
}finally{await mf.dispose()}
