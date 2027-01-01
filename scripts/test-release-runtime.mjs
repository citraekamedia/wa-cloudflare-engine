// Run after npm run build. Full bundled Worker, synthetic token and isolated
// SQLite Durable Object. No WhatsApp socket, Gemini key or remote deployment.
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {ENGINE_VERSION} from '../src/version.ts';
assert.equal(JSON.parse(fs.readFileSync('package.json','utf8')).version,ENGINE_VERSION);
const token='synthetic-local-token-only-for-regression-tests';
const dist=path.resolve('dist'),wasm=fs.readdirSync(dist).find(x=>x.endsWith('-nosimd.wasm'));
assert.ok(wasm,'Run npm run build before the runtime smoke');
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{
 name:'release-runtime-test',modules:[{type:'ESModule',path:path.join(dist,'index.js')},{type:'CompiledWasm',path:path.join(dist,wasm)}],modulesRoot:dist,
 compatibilityDate:'2026-12-01',compatibilityFlags:['nodejs_compat'],
 durableObjects:{SESSION:{className:'WhatsAppSession',useSQLite:true}},
 bindings:{API_TOKEN:token,BRAND_NAME:'Asisten Klien Uji',BRAND_OWNER:'Toko & Mitra Uji',BRAND_MARK:'KU'},
 outboundService:async()=>{throw Error('Unexpected outbound request in offline smoke')}
}]}));
try{
 const req=async(endpoint,{method='GET',body,auth=true,status=200}={})=>{
  const response=await mf.dispatchFetch('http://example.test'+endpoint,{method,headers:{...(auth?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal(response.status,status,endpoint);
  return response;
 };
 const get=async(endpoint,options)=> (await req(endpoint,options)).json();
 assert.equal((await get('/health',{auth:false})).version,ENGINE_VERSION);
 assert.deepEqual(await get('/api/v1/auth/check'),{authenticated:true});
 await req('/api/v1/auth/check',{auth:false,status:401});
 await req('/api/v1/auth/check',{method:'POST',status:405});
 const denied=await req('/status',{auth:false,status:401});assert.equal(denied.headers.get('WWW-Authenticate'),'Bearer');
 const wrong=await mf.dispatchFetch('http://example.test/status',{headers:{Authorization:'Bearer '+token.slice(0,-1)+'x'}});assert.equal(wrong.status,401);await wrong.body?.cancel();assert.equal(denied.headers.get('Cache-Control'),'no-store');assert.equal(denied.headers.get('X-Frame-Options'),'DENY');
 const publicPage=await req('/',{auth:false});assert.match(publicPage.headers.get('Content-Security-Policy')??'',/script-src 'self'/);assert.equal(publicPage.headers.get('X-Content-Type-Options'),'nosniff');
 await req('/__internal/watchdog',{method:'POST',status:404});
 const s=await get('/status');assert.equal(s.backendVersion,ENGINE_VERSION);assert.equal(s.status,'offline');assert.equal(s.diagnosticSummary.connection.level,'info');assert.equal(s.health['1'].onlinePercent,null);assert.equal(s.health['1'].unknown,720);assert.equal(s.resourceEstimate.actualUsage,null);assert.equal(s.resourceEstimate.continuousGBSeconds,11059.2);
 assert.equal(s.runtimeSavings.incomingAccepted,0);assert.equal(s.runtimeSavings.authWritesAvoided,0);
 assert.equal((await get('/api/v1/overview')).status.runtimeSavings.incomingDuplicates,0);
 const branded=await(await req('/',{auth:false})).text();assert.match(branded,/<title>Asisten Klien Uji<\/title>/);assert.match(branded,/Toko &amp; Mitra Uji/);assert.match(branded,/<span class="logo">KU<\/span>/);assert.ok(branded.includes('<small>v'+ENGINE_VERSION+'</small>'));
 const probe=await get('/probe');assert.equal(probe.crypto,true);assert.equal(probe.storage,true);
 assert.deepEqual((await get('/api/v1/invoices')).items,[]);
 const cfg={enabled:true,adminPhone:'6281234567890',onFallback:true,onOrder:true,onPayment:true,pauseOnOrder:false,pauseOnPayment:true};
 await get('/api/v1/handoff-settings',{method:'PUT',body:cfg});
 assert.deepEqual(await get('/api/v1/handoff-settings'),{...cfg,onInquiry:true,pauseOnInquiry:true});
 const inquiryOff={...cfg,onInquiry:false,pauseOnInquiry:false};
 await get('/api/v1/handoff-settings',{method:'PUT',body:inquiryOff});
 assert.deepEqual(await get('/api/v1/handoff-settings'),inquiryOff);
 const inquiryOn={...cfg,onInquiry:true,pauseOnInquiry:true};
 await get('/api/v1/handoff-settings',{method:'PUT',body:inquiryOn});
 assert.deepEqual(await get('/api/v1/handoff-settings'),inquiryOn);
 const handoff=await get('/api/v1/handoff-settings/test',{method:'POST',body:{}});
 assert.deepEqual(handoff,{state:'not_sent',reason:'offline'});
 await req('/api/v1/handoff-settings/test',{method:'POST',body:{},status:429});
 await req('/send',{method:'POST',body:{phone:'6281234567890',text:'local synthetic test'},status:409});
 assert.deepEqual((await get('/api/v1/handoffs')).items,[]);
 // CRM uses the same authenticated SQLite Durable Object and existing records.
 await req('/api/v1/crm/customers',{auth:false,status:401});
 assert.match(await(await req('/',{auth:false})).text(),/Kontak/);
 const crm='/api/v1/crm/',defaults=await get(crm+'settings');
 assert.equal(defaults.askName,true);assert.equal(defaults.autoStage,true);assert.equal(defaults.saveOutgoing,false);
 const updated={...defaults,askName:false};await get(crm+'settings',{method:'PUT',body:updated});assert.deepEqual(await get(crm+'settings'),updated);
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
 assert.deepEqual(await get(mod),{activeModule:'digital',revision:0,unified:true});
 assert.match(await(await req('/',{auth:false})).text(),/Katalog Produk/);
 const ebook=await get(products,{method:'POST',body:{name:'Ebook synthetic',price:25000,stock:3},status:201});
 await get(knowledge,{method:'PUT',body:{items:[{question:'FAQ digital',answer:'Synthetic'}],revision:0}});
 await req(mod,{method:'PUT',body:{activeModule:'bad'},status:409});
 await req(mod,{method:'PUT',body:{activeModule:'property'},status:409});
 const house=await get(products,{method:'POST',body:{module:'property',name:'Rumah synthetic',priceMode:'from',price:3000000000,details:{location:'Synthetic'}},status:201});
 const retail=await get(products,{method:'POST',body:{module:'retail',name:'Retail synthetic',price:100000,stock:2,discountType:'percent',discountValue:20},status:201});
 assert.equal(house.module,'property');
 assert.deepEqual(new Set((await get(products)).items.map(p=>p.id)),new Set([ebook.id,house.id,retail.id]));
 assert.deepEqual((await get(products+'?module=digital')).items.map(p=>p.id),[ebook.id]);
 assert.deepEqual((await get(products+'?module=property')).items.map(p=>p.id),[house.id]);
 assert.equal((await get(knowledge)).items[0].question,'FAQ digital');
 await req(knowledge,{method:'PUT',body:{items:[],revision:99},status:409});
 const cart='/api/v1/carts/'+contact.id;
 await req(cart,{method:'PUT',body:{items:[{productId:house.id,quantity:1}]},status:409});
 const items=[{productId:ebook.id,quantity:1},{productId:retail.id,quantity:1}];
 await get(cart,{method:'PUT',body:{items}});
 assert.deepEqual((await get(cart)).items,items);
 await req(cart,{method:'PUT',body:{items:[{productId:retail.id,quantity:3}]},status:409});
 assert.deepEqual((await get(cart)).items,items);
 assert.deepEqual((await get('/api/v1/inquiries')).items,[]);
 await req('/api/v1/data/backup',{auth:false,status:401});
 const backup=await get('/api/v1/data/backup');
 assert.equal(backup.format,'wa-sales-business');assert.equal(backup.version,2);assert.match(backup.checksum,/^[a-f0-9]{64}$/);
 const preview=await get('/api/v1/data/preview',{method:'POST',body:{backup}});assert.equal(preview.integrity,'verified');assert.equal(preview.count,backup.rows.length);
 await req('/api/v1/data/preview',{auth:false,method:'POST',body:{backup},status:401});
 const tampered={...backup,createdAt:backup.createdAt+1};await req('/api/v1/data/preview',{method:'POST',body:{backup:tampered},status:400});
 await req('/api/v1/data/restore',{method:'POST',body:{confirm:'RESTORE DATA',backup:tampered},status:400});
 assert.deepEqual((await get(cart)).items,items);
 await req('/api/v1/data/restore',{method:'POST',body:{confirm:'WRONG',backup},status:400});
 assert.deepEqual((await get(cart)).items,items);

 // Restore only synthetic local data, never production.
 const legacy={format:backup.format,version:1,createdAt:backup.createdAt,rows:backup.rows.map(([k,v])=>k==='ec:business-module'?[k,{activeModule:'retail',revision:2}]:[k,v])};
 const brokenIndex={...legacy,rows:[...legacy.rows,['ec:invoice-code:INV-99999999','missing-order']]};
 await req('/api/v1/data/preview',{method:'POST',body:{backup:brokenIndex},status:400});
 assert.deepEqual((await get(cart)).items,items);
 const malformed={...legacy,rows:legacy.rows.map(([k,v])=>k.startsWith('ec:product:')?[k,{...v,price:-1}]:[k,v])};
 await req('/api/v1/data/preview',{method:'POST',body:{backup:malformed},status:400});
 await req('/api/v1/data/restore',{method:'POST',body:{confirm:'RESTORE DATA',backup:malformed},status:400});
 assert.deepEqual((await get(cart)).items,items);
 const invalid={...legacy,rows:legacy.rows.map(([k,v])=>k==='ec:business-module'?[k,{activeModule:'invalid',revision:2}]:[k,v])};
 await req('/api/v1/data/restore',{method:'POST',body:{confirm:'RESTORE DATA',backup:invalid},status:400});
 assert.deepEqual((await get(cart)).items,items);
 await get('/api/v1/data/restore',{method:'POST',body:{confirm:'RESTORE DATA',backup:legacy}});
 assert.deepEqual(await get(mod),{activeModule:'retail',revision:2,unified:true});
 assert.deepEqual(new Set((await get(products)).items.map(p=>p.id)),new Set([ebook.id,house.id,retail.id]));
 assert.deepEqual((await get(cart)).items,items);
 assert.equal((await get(fu+'settings')).enabled,false);
 const noModule={...legacy,rows:legacy.rows.filter(([k])=>k!=='ec:business-module')};
 await get('/api/v1/data/restore',{method:'POST',body:{confirm:'RESTORE DATA',backup:noModule}});
 assert.deepEqual(await get(mod),{activeModule:'digital',revision:0,unified:true});

 console.log('Full-worker local smoke passed: versions, auth, runtime, CRM, follow-up settings, consent and unsendable contact guards, queues, history, offline send and unified catalog, cart guards and backup. No external sends.');
}finally{await mf.dispose()}

// Missing SESSION binding: authentication succeeds with the synthetic token,
// while status fails explicitly. No storage or external sends are possible.
const noSession=new Miniflare(convertV4MiniflareOptions({workers:[{
 name:'auth-without-session-test',modules:[{type:'ESModule',path:path.join(dist,'index.js')},{type:'CompiledWasm',path:path.join(dist,wasm)}],modulesRoot:dist,
 compatibilityDate:'2026-12-01',compatibilityFlags:['nodejs_compat'],bindings:{API_TOKEN:token},
 outboundService:async()=>{throw Error('Unexpected outbound request in offline smoke')}
}]}));
try{
 const headers={Authorization:'Bearer '+token};
 const auth=await noSession.dispatchFetch('http://example.test/api/v1/auth/check',{headers});
 assert.equal(auth.status,200);assert.deepEqual(await auth.json(),{authenticated:true});
 const denied=await noSession.dispatchFetch('http://example.test/api/v1/auth/check');assert.equal(denied.status,401);await denied.body?.cancel();
 const status=await noSession.dispatchFetch('http://example.test/status',{headers});assert.equal(status.status,503);assert.equal((await status.json()).code,'SESSION_BINDING_UNAVAILABLE');
}finally{await noSession.dispose()}
