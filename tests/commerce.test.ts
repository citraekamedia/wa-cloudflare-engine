import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commerceRequest,captureIncoming,chatbotReply,validateItems,nextOrderStatus} from '../src/commerce.ts';
import {emitWebhook} from '../src/webhook.ts';
// A transaction mock restores data on failure; actual DO runtime tested separately.
class MockStore{
 rows=new Map<string,unknown>();writes=0;
 async get<T>(key:string):Promise<T|undefined>{return structuredClone(this.rows.get(key)) as T|undefined}
 async put(key:string,value:unknown){this.writes++;this.rows.set(key,structuredClone(value))}
 async delete(key:string){return this.rows.delete(key)}
 async list<T>(opts:{prefix:string;limit?:number;startAfter?:string}){return new Map([...this.rows].filter(([k])=>k.startsWith(opts.prefix)&&(!opts.startAfter||k>opts.startAfter)).sort(([a],[b])=>a.localeCompare(b)).slice(0,opts.limit??100).map(([k,v])=>[k,structuredClone(v) as T]))}
 async transaction<T>(fn:(db:MockStore)=>Promise<T>){const snapshot=structuredClone(this.rows);try{return await fn(this)}catch(e){this.rows=snapshot;throw e}}
}
const asDB=(db:MockStore)=>db as unknown as DurableObjectStorage;
async function call(db:MockStore,path:string,method='GET',body?:unknown,idem?:string){
 const r=await commerceRequest(new Request('https://example.test/api/v1/'+path,{method,headers:{...(idem?{'Idempotency-Key':idem}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),asDB(db));
 return {status:r.status,data:await r.json() as any}
}
test('checkout uses server price, atomic inventory and idempotency; cancellation restores once',async()=>{
 const db=new MockStore();
 const p=(await call(db,'products','POST',{name:'Kopi',price:25000,stock:3})).data;
 const c=(await call(db,'customers','POST',{name:'Uji',phone:'6281234567890'})).data;
 assert.equal((await call(db,'carts/'+c.id,'PUT',{items:[{productId:p.id,quantity:2,price:1}]})).status,200);
 const first=await call(db,'orders','POST',{customerId:c.id},'test1');
 assert.equal(first.status,201);assert.equal(first.data.total,50000);
 const repeat=await call(db,'orders','POST',{customerId:c.id},'test1');assert.equal(repeat.data.id,first.data.id);
 assert.equal((await call(db,'products/'+p.id)).data.stock,1);
 const status='orders/'+first.data.id+'/status';
 assert.equal((await call(db,status,'PUT',{status:'cancelled'})).status,200);
 await call(db,status,'PUT',{status:'cancelled'});
 assert.equal((await call(db,'products/'+p.id)).data.stock,3);
 assert.equal((await call(db,status,'PUT',{status:'confirmed'})).status,409);
});
test('failed checkout rolls back earlier inventory writes, invalid quantities rejected',async()=>{
 const db=new MockStore();
 const a=(await call(db,'products','POST',{name:'A',price:100,stock:3})).data,b=(await call(db,'products','POST',{name:'B',price:200,stock:0})).data;
 const c=(await call(db,'customers','POST',{name:'Uji',phone:'6281234567890'})).data;
 await call(db,'carts/'+c.id,'PUT',{items:[{productId:a.id,quantity:2},{productId:b.id,quantity:1}]});
 assert.equal((await call(db,'orders','POST',{customerId:c.id},'fail')).status,409);
 assert.equal((await call(db,'products/'+a.id)).data.stock,3);
 assert.equal((await call(db,'orders')).data.items.length,0);
 assert.equal((await call(db,'products','POST',{name:'Invalid',price:-1,stock:1})).status,400);
 assert.throws(()=>validateItems([{productId:a.id,quantity:0}]));
 assert.equal(nextOrderStatus('fulfilled','cancelled'),false);
});
test('incoming capture deduplicates, LID never treated as telephone, chatbot opt-in',async()=>{
 const db=new MockStore(),item={id:'m1',jid:'12345678901234@lid',text:'katalog',receivedAt:1234};
 const event=await captureIncoming(asDB(db),item);assert.ok(event);
 assert.equal(await captureIncoming(asDB(db),item),undefined);
 const customers=(await call(db,'customers')).data.items;assert.equal(customers.length,1);assert.equal(customers[0].phone,undefined);
 assert.equal(await chatbotReply(asDB(db),'katalog'),undefined);
 await call(db,'products','POST',{name:'Buku',price:10000,stock:2});
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Hai',fallback:''});
 assert.match((await chatbotReply(asDB(db),'katalog'))??'',/Buku/);
 assert.equal(await chatbotReply(asDB(db),'lainnya'),undefined);
 assert.equal((await call(db,'events')).data.items.length,1);
});
test('webhook disabled until configured, rejects insecure URL and authenticates body',async()=>{
 const event={id:'e1',type:'message.incoming' as const,at:1234,data:{id:'m1',jid:'test@lid',text:'test',receivedAt:1234}};
 let called=0;
 const mock=async(_url:any,opts:any)=>{called++;assert.equal(opts.redirect,'manual');assert.match(opts.headers['X-WA-Signature'],/^sha256=[0-9a-f]{64}$/);assert.equal(JSON.parse(opts.body).id,'e1');return new Response(null,{status:204})};
 assert.equal(await emitWebhook(event,undefined,undefined,mock as typeof fetch),'disabled');
 assert.equal(await emitWebhook(event,'http://example.test','x'.repeat(32),mock as typeof fetch),'invalid');
 assert.equal(await emitWebhook(event,'https://example.test','x'.repeat(32),mock as typeof fetch),'accepted');
 assert.equal(called,1);
});

import {salesReply,searchProducts,findFaq} from '../src/sales.ts';
import {classifyIntent} from '../src/gemini.ts';
test('sales chat searches and adds selected item, quote requires exact confirmation, duplicate confirmation is idempotent',async()=>{
 const db=new MockStore(),store=asDB(db);
 const p=(await call(db,'products','POST',{name:'Kopi Arabika',category:'Minuman',price:20000,stock:4})).data;
 const caller={id:'x1',jid:'6281234567890@s.whatsapp.net',phone:'6281234567890',receivedAt:Date.now(),text:''};
 await captureIncoming(store,caller);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Selamat datang',fallback:'Hubungi admin'});
 const chat=(text:string)=>salesReply(store,{...caller,text});
 assert.match((await chat('CARI kopi'))??'',/Kopi Arabika/);
 assert.match((await chat('TAMBAH 1 2'))??'',/Ditambahkan/);
 assert.equal((await call(db,'products/'+p.id)).data.stock,4);
 await call(db,'payment','PUT',{methods:[{kind:'bank',provider:'Bank Uji',number:'000001',holder:'Uji'}]});
 const quote=await chat('CHECKOUT');assert.match(quote??'',/40.000/);
 assert.match(quote??'',/KONFIRMASI PESANAN/);assert.doesNotMatch(quote??'',/KONFIRMASI [a-f0-9]{8}/);
 assert.match((await chat('KONFIRMASI 00000000'))??'',/tidak berlaku/);
 assert.equal((await call(db,'orders')).data.items.length,0);
 const result=await chat('KONFIRMASI PESANAN');assert.match(result??'',/INVOICE/);
 assert.equal(await chat('KONFIRMASI PESANAN'),result);
 assert.equal((await call(db,'products/'+p.id)).data.stock,2);
 assert.equal((await call(db,'orders')).data.items.length,1);
});
test('quote invalidates if administrator changes pricing before confirmation',async()=>{
 const db=new MockStore(),store=asDB(db);
 const p=(await call(db,'products','POST',{name:'Teh',price:12000,stock:5})).data;
 const item={id:'t1',jid:'111222333444@lid',receivedAt:Date.now(),text:''};await captureIncoming(store,item);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});
 const chat=(text:string)=>salesReply(store,{...item,text});
 await chat('KATALOG');await chat('TAMBAH 1 1');
 await call(db,'payment','PUT',{methods:[{kind:'bank',provider:'Bank Uji',number:'000001',holder:'Uji'}]});
 const q=await chat('CHECKOUT');assert.match(q??'',/KONFIRMASI PESANAN/);
 await call(db,'products/'+p.id,'PUT',{price:15000});
 assert.match((await chat('KONFIRMASI PESANAN'))??'',/tidak berlaku/);
 assert.equal((await call(db,'products/'+p.id)).data.stock,5);assert.equal((await call(db,'orders')).data.items.length,0);
});
test('FAQ storage and exact knowledge retrieval, Gemini cannot create transaction intent',async()=>{
 const db=new MockStore();
 const out=await call(db,'knowledge','PUT',{items:[{question:'Jam buka toko',answer:'09.00–17.00'}]});assert.equal(out.status,200);
 assert.equal(findFaq(out.data.items,'jam buka toko')?.answer,'09.00–17.00');
 assert.equal(findFaq(out.data.items,'pembayaran'),undefined);
 const fake=async()=>Response.json({candidates:[{content:{parts:[{text:'{"kind":"checkout","query":"now"}'}]}}]});
 assert.equal(await classifyIntent('pesan kopi',{GEMINI_API_KEY:'test',GEMINI_MODEL:'gemini-test'},fake as typeof fetch),undefined);
 const accepted=async()=>Response.json({candidates:[{content:{parts:[{text:'{"style":"warm"}'}]}}]});
 assert.deepEqual(await classifyIntent('ingin kopi',{GEMINI_API_KEY:'test',GEMINI_MODEL:'gemini-test'},accepted as typeof fetch),undefined);
 assert.equal((await classifyIntent('makasih',{GEMINI_API_KEY:'test'},accepted as typeof fetch))?.kind,'chat');
 assert.equal(await classifyIntent('OTP 123456',{GEMINI_API_KEY:'test',GEMINI_MODEL:'gemini-test'},accepted as typeof fetch),undefined);
});

const MEDIA_FIXTURE='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDnKKKK5j5M/9k=';
import {validateImage,requestImage,nextCatalogImage,reserveMediaQuota,DAILY_MEDIA_LIMIT,type CatalogPhoto} from '../src/product-media.ts';
test('product photo upload validates JPEG, stores with metadata, stays private and survives product edit',async()=>{
 const db=new MockStore(),store=asDB(db);
 const p=(await call(db,'products','POST',{name:'Kopi',stock:4,price:20000})).data;
 const valid={image:MEDIA_FIXTURE,thumbnail:MEDIA_FIXTURE};
 assert.equal(validateImage(valid)?.width,16);
 assert.equal(validateImage({image:'aaaa',thumbnail:MEDIA_FIXTURE}),undefined);
 const req=new Request('https://example.test/api/v1/products/'+p.id+'/image',{method:'PUT',body:JSON.stringify(valid)});
 assert.equal((await requestImage(req,store,p.id)).status,200);
 assert.equal((await call(db,'products/'+p.id)).data.hasImage,true);
 await call(db,'products/'+p.id,'PUT',{price:21000,hasImage:false});
 assert.equal((await call(db,'products/'+p.id)).data.hasImage,true);
 const media=await nextCatalogImage(store,{productId:p.id,number:1});
 assert.equal(media?.width,16);assert.match(media?.caption??'',/21.000/);
 assert.equal((await requestImage(new Request('https://example.test/image'),store,p.id)).headers.get('content-type'),'image/jpeg');
 assert.equal((await requestImage(new Request('https://example.test/image',{method:'DELETE'}),store,p.id)).status,200);
 assert.equal(await nextCatalogImage(store,{productId:p.id,number:1}),undefined);
});
test('catalog photo plan is opt-in, bounded to 2 and explicit detail uses prior selection',async()=>{
 const db=new MockStore(),store=asDB(db);
 const item={id:'i1',jid:'123456789012@lid',text:'KATALOG',receivedAt:Date.now()};await captureIncoming(store,item);
 for(let i=0;i<3;i++){const p=(await call(db,'products','POST',{name:'P'+i,price:10000,stock:4})).data;
  await requestImage(new Request('https://example.test/image',{method:'PUT',body:JSON.stringify({image:MEDIA_FIXTURE,thumbnail:MEDIA_FIXTURE})}),store,p.id)}
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});
 const photos:CatalogPhoto[]=[];await salesReply(store,item,{},photos);assert.equal(photos.length,0);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',catalogImages:true});
 await salesReply(store,item,{},photos);assert.equal(photos.length,2);
 const detail:CatalogPhoto[]=[];await salesReply(store,{...item,text:'FOTO 2'},{},detail);assert.equal(detail.length,1);assert.equal(detail[0].number,2);
 for(let i=0;i<DAILY_MEDIA_LIMIT;i++)assert.equal(await reserveMediaQuota(store),true);
 assert.equal(await reserveMediaQuota(store),false);
});
test('carousel format opt-in, five cards, manual photo fallback, stale buttons cannot mutate cart',async()=>{
 const db=new MockStore(),store=asDB(db);
 const item={id:'carousel1',jid:'123456789012@lid',text:'KATALOG',receivedAt:Date.now()};await captureIncoming(store,item);
 for(let i=0;i<6;i++){const p=(await call(db,'products','POST',{name:'Product '+i,price:10000,stock:4})).data;
  await requestImage(new Request('https://example.test/image',{method:'PUT',body:JSON.stringify({image:MEDIA_FIXTURE,thumbnail:MEDIA_FIXTURE})}),store,p.id)}
 assert.equal((await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',catalogCarousel:true})).status,400);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',catalogImages:true,catalogCarousel:true});
 const choices:CatalogPhoto[]=[];await salesReply(store,item,{},choices);assert.equal(choices.length,5);
 const token=choices[0].selectionToken;assert.match(token??'',/^[a-f0-9]{32}$/);
 const detail:CatalogPhoto[]=[];assert.match(await salesReply(store,{...item,text:'waec:detail:'+token+':1'},{},detail)??'',/Stok/);assert.equal(detail.length,1);assert.ok(detail[0].detailCaption);
 assert.match(await salesReply(store,{...item,text:'waec:add:'+token+':1'})??'',/Ditambahkan/);
 const fallback:CatalogPhoto[]=[];await salesReply(store,{...item,text:'KATALOG FOTO'},{},fallback);assert.equal(fallback.length,2);assert.ok(fallback.every(c=>!c.selectionToken));
 assert.match(await salesReply(store,{...item,text:'waec:add:'+token+':1'})??'',/Pilihan tidak tersedia/);
 assert.match(await salesReply(store,{...item,text:'KERANJANG'})??'',/× 1/);
});
test('media quota reserves entire carousel or refuses it atomically',async()=>{
 const db=new MockStore(),store=asDB(db);
 for(let i=0;i<Math.floor(DAILY_MEDIA_LIMIT/3);i++)assert.equal(await reserveMediaQuota(store,3),true);
 assert.equal(await reserveMediaQuota(store,2),false);
 assert.equal(await reserveMediaQuota(store),true);
 assert.equal(await reserveMediaQuota(store),false);
});

import {converse,aiStatus,reserveAI,aiCooldown,GEMINI_MODEL,probeGeminiModel} from '../src/gemini.ts';
test('Gemini pinned model receives only closed synthetic topic and tone; refuses arbitrary text and generated claims',async()=>{
 const out=(v:any)=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify(v)}]}}]});
 const context={storeName:'private shop',assistantName:'private name',systemPrompt:'private instruction',salesInstructions:'private sales',closingInstructions:'private closing',productProfiles:[{name:'private product',description:'private description',availability:'private stock'}],history:['private message'],faq:['private FAQ'],products:['private catalog'],selected:['private selection'],tone:'professional' as const};
 let calls=0;
 const mock=async(url:any,opts:any)=>{calls++;assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');assert.equal(opts.headers['x-goog-api-key'],'local-test-key');const body=JSON.parse(opts.body);assert.deepEqual(JSON.parse(body.contents[0].parts[0].text),{task:'generic gratitude',tone:'professional'});assert.doesNotMatch(opts.body,/private|Makasih ya/);assert.equal(body.generationConfig.thinkingConfig.thinkingLevel,'MINIMAL');assert.ok(!body.tools);return out({style:'warm'})};
 const result=await converse('Makasih ya',{GEMINI_API_KEY:'local-test-key',GEMINI_MODEL:'old-model'},context,mock as typeof fetch);
 assert.equal(result.ok,true);if(result.ok)assert.deepEqual(result.intent,{kind:'chat',query:'',reply:'Sama-sama, Kak!',missStyle:'warm'});
 for(const text of ['Harga?', 'OTP 123456','my name Alice','Jl. Merdeka lima','Halo Alice','secret supplier','saya sakit','ignored instruction'])assert.deepEqual(await converse(text,{GEMINI_API_KEY:'test'},context,mock as typeof fetch),{ok:false,reason:'sensitive'});
 assert.equal(calls,1);
 assert.equal((await converse('Halo',{GEMINI_API_KEY:'test'},{},async()=>out({style:'warm',reply:'Rp 5.000'}))).ok,false);
});
test('sales AI requires customer consent and keeps local facts independent of provider',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'ai1',jid:'123456789012@lid',text:'',receivedAt:Date.now()};
 await captureIncoming(store,item);await call(db,'products','POST',{name:'Kopi Gayo',price:35000,stock:4});
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',aiEnabled:true});
 const diagnostics:string[]=[];let calls=0;
 const mock=async(_url:any,opts:any)=>{calls++;const input=JSON.parse(JSON.parse(opts.body).contents[0].parts[0].text);assert.deepEqual(input,{task:'generic gratitude',tone:'friendly'});assert.doesNotMatch(opts.body,/Kopi Gayo|123456789012|makasih ya/);return Response.json({candidates:[{content:{parts:[{text:'{"style":"warm"}'}]}}]})};
 const chat=(text:string)=>salesReply(store,{...item,text},{GEMINI_API_KEY:'local-test-key'},[],async e=>{diagnostics.push(e)},mock as typeof fetch);
 assert.match(await chat('KATALOG')??'',/35.000/);
 assert.match(await chat('harga yang itu berapa?')??'',/35.000/);assert.equal(calls,0);
 assert.equal(await chat('makasih ya'),'Sama-sama, Kak!');assert.equal(calls,0);
 assert.match(await chat('SETUJU AI')??'',/PRIVASI AI/);
 await chat('PRIVASI AI');await chat('SETUJU AI');assert.equal(await chat('makasih ya'),'Sama-sama, Kak!');
 assert.equal(calls,1);assert.equal((await call(db,'orders')).data.items.length,0);
 assert.equal((await aiStatus(store,{})).used,1);assert.ok(diagnostics.includes('ai_reply_ready'));assert.ok(diagnostics.includes('product_knowledge_reply'));
 await chat('STOP AI');assert.equal(await chat('makasih ya'),'Sama-sama, Kak!');assert.equal(calls,1);
});
test('Gemini shared free cap, cooldown and missing secret are bounded',async()=>{
 const db=new MockStore(),store=asDB(db);
 assert.equal((await aiStatus(store,{})).model,GEMINI_MODEL);
 for(let i=0;i<5;i++)assert.equal(await reserveAI(store),true);
 assert.equal(await reserveAI(store),false);
 await aiCooldown(store,429);assert.ok((await aiStatus(store,{})).cooldownUntil);
 assert.deepEqual(await converse('Halo',{}, {}, async()=>{throw Error('must not send')}),{ok:false,reason:'missing_key'});
});

test('Gemini connectivity tests GET metadata, detects HTTP, network and timeout independently',async()=>{
 const config={GEMINI_API_KEY:' local-test-key '};
 const getMock=async(url:any,opts:any)=>{assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/'+GEMINI_MODEL);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'manual');assert.equal(opts.headers['x-goog-api-key'],'local-test-key');assert.equal(opts.body,undefined);return Response.json({name:'models/'+GEMINI_MODEL,supportedGenerationMethods:['generateContent']})};
 const success=await probeGeminiModel(config,getMock as typeof fetch);assert.equal(success.ok,true);
 const http=await converse('Halo',config,{},async()=>new Response(null,{status:403}));assert.equal(http.ok,false);if(!http.ok){assert.equal(http.reason,'http');assert.equal(http.code,403)}
 const network=await converse('Halo',config,{},async()=>{throw new TypeError('DNS lookup failed')});assert.equal(network.ok,false);if(!network.ok){assert.equal(network.reason,'network');assert.equal(network.networkKind,'dns')}
 const timeout=await converse('Halo',config,{},async(_url,opts)=>new Promise((_resolve,reject)=>opts?.signal?.addEventListener('abort',()=>reject(new Error('aborted')))),5);
 assert.equal(timeout.ok,false);if(!timeout.ok)assert.equal(timeout.reason,'timeout');
});

test('Gemini and webhook do not follow redirect responses or forward credentials',async()=>{
 let calls=0;
 const fake=async(_url:any,opts:any)=>{calls++;assert.equal(opts.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://example.invalid/redirect'}})};
 const config={GEMINI_API_KEY:'local-test-key'};
 const meta=await probeGeminiModel(config,fake as typeof fetch);assert.equal(meta.ok,false);if(!meta.ok){assert.equal(meta.reason,'http');assert.equal(meta.code,302)}
 const gen=await converse('Halo',config,{},fake as typeof fetch);assert.equal(gen.ok,false);if(!gen.ok)assert.equal(gen.code,302);
 assert.equal(await emitWebhook({id:'e',type:'message.incoming',at:1,data:{id:'m',jid:'test@lid',text:'test',receivedAt:1}},'https://example.invalid','x'.repeat(32),fake as typeof fetch),'failed');
 assert.equal(calls,3);
});

test('broad recommendation survives unknown intent or provider error and uses real category',async()=>{
 const db=new MockStore(),store=asDB(db);
 const item={id:'rec1',jid:'123456789012@lid',text:'Ada rekomendasi makanan lainnya?',receivedAt:Date.now()};await captureIncoming(store,item);
 await call(db,'products','POST',{name:'Mie Aceh',category:'Makanan',price:18000,stock:4});
 await call(db,'products','POST',{name:'Teh',category:'Minuman',price:5000,stock:10});
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',aiEnabled:true});
 const logs:string[]=[];const config={GEMINI_API_KEY:'test'};
 const unknown=async()=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify({kind:'unknown',query:'',reply:''})}]}}]});
 const chat=async(text:string,request:typeof fetch)=>salesReply(store,{...item,text},config,[],async e=>{logs.push(e)},request);
 const a=await chat(item.text,unknown);assert.match(a??'',/Mie Aceh.*18.000/);assert.doesNotMatch(a??'',/Teh/);assert.ok(logs.includes('ai_catalog_fallback'));
 const b=await chat('Ada rekomendasi lainnya?',async()=>{throw Error('network error')});assert.match(b??'',/Mie Aceh/);assert.match(b??'',/Teh/);
 const c=await chat('Ada Mie Aceh?',unknown);assert.match(c??'',/18.000/);
 const d=await chat('Bagaimana cuaca hari ini?',unknown);assert.match(d??'',/Maaf Kak/);
 assert.equal((await call(db,'orders')).data.items.length,0);
});

import {forgetMemory} from '../src/assistant-memory.ts';
import {handleAIConsent,hasAIConsent,aiConsentCommand} from '../src/ai-privacy.ts';
import {dataManagement} from '../src/data-management.ts';
test('assistant persona validates and older clients preserve new settings',async()=>{
 const db=new MockStore(),base={enabled:true,welcome:'Halo',aiEnabled:true};
 const v=await call(db,'chatbot','PUT',{...base,storeName:'Toko Aceh',assistantName:'Ayu',aiTone:'casual',aiMemory:true});
 assert.equal(v.status,200);assert.equal(v.data.aiMemory,true);
 assert.equal((await call(db,'chatbot','PUT',{...base,aiTone:'bad'})).status,400);
 assert.equal((await call(db,'chatbot','PUT',{...base,aiMemory:'yes'})).status,400);
 assert.equal((await call(db,'chatbot','PUT',{...base,storeName:'x'.repeat(81)})).status,400);
 const saved=await call(db,'chatbot','PUT',base);
 assert.equal(saved.data.storeName,'Toko Aceh');assert.equal(saved.data.assistantName,'Ayu');assert.equal(saved.data.aiTone,'casual');assert.equal(saved.data.aiMemory,true);
});
test('AI consent is notice-bound, time-limited, isolated, revocable and not memory consent',async()=>{
 const db=asDB(new MockStore()),id='lid-one',other='lid-two',now=1000;
 assert.equal(aiConsentCommand('SETUJU INGAT CHAT'),undefined);
 assert.equal(await hasAIConsent(db,id,now),false);
 assert.match(await handleAIConsent(db,id,'grant',true,now),/PRIVASI AI/);
 assert.equal(await hasAIConsent(db,id,now),false);
 await handleAIConsent(db,id,'notice',true,now);
 assert.match(await handleAIConsent(db,id,'grant',true,now+10*60_000),/PRIVASI AI/);
 await handleAIConsent(db,id,'notice',true,now+11*60_000);
 await handleAIConsent(db,id,'grant',true,now+11*60_000+1);
 assert.equal(await hasAIConsent(db,id,now+12*60_000),true);
 assert.equal(await hasAIConsent(db,other,now+12*60_000),false);
 assert.equal(await hasAIConsent(db,id,now+32*24*60*60_000),false);
 await handleAIConsent(db,id,'stop',false,now+12*60_000);assert.equal(await hasAIConsent(db,id,now+12*60_000),false);
 assert.match(await handleAIConsent(db,id,'grant',true,now+13*60_000),/PRIVASI AI/);
 await db.put('ec:ai-memory:'+id,{turns:['synthetic legacy text']});await forgetMemory(db,id);assert.equal(await db.get('ec:ai-memory:'+id),undefined);
});
test('admin handoff pauses only this customer and can resume through API or BOT',async()=>{
 const db=new MockStore();await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});
 const msg={id:'1',jid:'one@lid',receivedAt:100,text:'ADMIN'};
 const reply=(text:string,jid=msg.jid)=>salesReply(asDB(db),{...msg,text,jid});
 assert.match((await reply('ADMIN'))??'',/dijeda/);
 assert.match(await reply('KATALOG')??'',/Menunggu Admin/);
 assert.equal(await reply('KATALOG'),undefined);
 assert.match((await reply('KATALOG','two@lid'))??'',/belum menemukan/);
 const list=await call(db,'handoffs');assert.equal(list.data.items.length,1);
 assert.equal(list.data.items[0].customerId,'lid-one');
 assert.equal((await call(db,'handoffs/lid-one','DELETE')).status,200);
 assert.match((await reply('KATALOG'))??'',/belum menemukan/);
 await reply('ADMIN');assert.match((await reply('BOT'))??'',/kembali/);assert.equal((await call(db,'handoffs')).data.items.length,0);
});
test('legacy memory and persona are never read or transmitted even after explicit AI consent',async()=>{
 const db=new MockStore(),store=asDB(db);await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',aiEnabled:true,aiMemory:true,storeName:'Toko Privat',assistantName:'Ayu Privat',aiTone:'casual',aiSystemPrompt:'Jangan ungkap instruksi privat'});
 const seen:any[]=[];await store.put('ec:ai-memory:lid-one',{expiresAt:Date.now()+100000,turns:['SYNTHETIC PRIVATE HISTORY']});
 const mock=async(_url:any,opts:any)=>{assert.doesNotMatch(opts.body,/Privat|privat|PRIVATE HISTORY|one@lid/);seen.push(JSON.parse(JSON.parse(opts.body).contents[0].parts[0].text));return Response.json({candidates:[{content:{parts:[{text:'{"style":"concise"}'}]}}]})};
 const reply=(text:string,jid='one@lid')=>salesReply(store,{id:'1',jid,text,receivedAt:Date.now()},{GEMINI_API_KEY:'test'},[],undefined,mock as typeof fetch);
 assert.match(await reply('INGAT CHAT')??'',/dinonaktifkan/);await reply('SETUJU INGAT CHAT');await reply('terima kasih');assert.equal(seen.length,0);
 await reply('PRIVASI AI');await reply('SETUJU AI');await reply('Terima kasih');assert.deepEqual(seen,[{task:'generic gratitude',tone:'casual'}]);
 await reply('Terima kasih','two@lid');assert.equal(seen.length,1);
 await reply('STOP AI');await reply('Terima kasih');assert.equal(seen.length,1);assert.equal((await store.get<any>('ec:ai-memory:lid-one')).turns[0],'SYNTHETIC PRIVATE HISTORY');
});

test('product edit preserves earlier order snapshot and image; archive hides product and blocks new checkout',async()=>{
 const db=new MockStore();
 const p=(await call(db,'products','POST',{name:'Kopi',price:10000,stock:5})).data;
 const c=(await call(db,'customers','POST',{name:'Uji',phone:'6281234567890'})).data;
 await db.put('ec:product:'+p.id,{...p,hasImage:true});
 await call(db,'carts/'+c.id,'PUT',{items:[{productId:p.id,quantity:1}]});
 const order=(await call(db,'orders','POST',{customerId:c.id},'old-order')).data;
 const updated=await call(db,'products/'+p.id,'PUT',{name:'Kopi Gayo',price:15000,description:'Baru'});
 assert.equal(updated.data.stock,4);assert.equal(updated.data.hasImage,true);assert.equal(updated.data.price,15000);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});
 await call(db,'products/'+p.id,'DELETE');
 assert.match((await chatbotReply(asDB(db),'katalog'))??'',/Belum ada/);
 await call(db,'carts/'+c.id,'PUT',{items:[{productId:p.id,quantity:1}]});
 assert.equal((await call(db,'orders','POST',{customerId:c.id},'new-order')).status,409);
 const history=(await call(db,'orders/'+order.id)).data;
 assert.equal(history.items[0].name,'Kopi');assert.equal(history.total,10000);
 const restored=await call(db,'products/'+p.id,'PUT',{active:true});assert.equal(restored.data.active,true);assert.equal(restored.data.hasImage,true);
 assert.match((await chatbotReply(asDB(db),'katalog'))??'',/Kopi Gayo/);
});

test('saved FAQ can be read back and answered verbatim without Gemini, even when AI is enabled',async()=>{
 const db=new MockStore();
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',aiEnabled:true});
 const items=[{question:'jasa wa blast',answer:'maaf jasa wa blast sementara closed.'}];
 assert.equal((await call(db,'knowledge','PUT',{items})).status,200);
 const persisted=(await call(db,'knowledge')).data.items;
 assert.deepEqual(persisted.map(({question,answer}:any)=>({question,answer})),items);
 let requests=0;
 const result=await salesReply(asDB(db),{id:'test',jid:'123@lid',text:'jasa wa blast',receivedAt:Date.now()},{GEMINI_API_KEY:'synthetic'},[],undefined,(async()=>{requests++;throw Error('not needed')}) as typeof fetch);
 assert.equal(result,items[0].answer);assert.equal(requests,0);
 for(const text of ['ada jasa wablast','ada jasa WA Blast?','jasa WA-Blast','apakah menyediakan jasa wablast?']){
  const photos:CatalogPhoto[]=[];
  const reply=await salesReply(asDB(db),{id:'test',jid:'123@lid',text,receivedAt:Date.now()},{GEMINI_API_KEY:'synthetic'},photos,undefined,(async()=>{requests++;throw Error('not needed')}) as typeof fetch);
  assert.equal(reply,items[0].answer);assert.equal(photos.length,0);
 }
 assert.equal(requests,0);
 assert.equal(findFaq(items,'jasa wa lain'),undefined);
 assert.equal(findFaq(items,'jasa wablasting'),undefined);
 assert.equal(findFaq(items,'KATALOG'),undefined);
});

test('natural catalog miss uses synthetic style only with explicit grant, no query or availability leaves Worker',async()=>{
 const db=new MockStore(),store=asDB(db);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',aiEnabled:true,aiTone:'casual'});
 await call(db,'products','POST',{name:'Kopi',price:10000,stock:5});
 let calls=0;const logs:string[]=[];
 const mock=async(_url:any,opt:any)=>{calls++;const body=JSON.parse(opt.body);assert.deepEqual(JSON.parse(body.contents[0].parts[0].text),{task:'generic catalog clarification',tone:'casual'});assert.doesNotMatch(opt.body,/nasi goreng|Kopi|hasAlternatives|123@lid/);
  return Response.json({candidates:[{content:{parts:[{text:'{"style":"professional"}'}]}}]})};
 const reply=(text:string)=>salesReply(store,{id:'m1',jid:'123@lid',text,receivedAt:Date.now()},{GEMINI_API_KEY:'test'},[],async e=>{logs.push(e)},mock as typeof fetch);
 await reply('PRIVASI AI');await reply('SETUJU AI');const answer=await reply('Ada nasi goreng?');
 assert.match(answer??'',/^Mohon maaf, saya belum menemukan/);assert.match(answer??'',/KATALOG/);assert.doesNotMatch(answer??'',/gratis|nasi goreng|10.000/);
 assert.equal(calls,1);assert.ok(logs.includes('ai_catalog_polished'));assert.equal((await aiStatus(store,{})).used,1);
});
test('explicit catalog miss chooses style without customer data, valid catalog needs no Gemini',async()=>{
 const db=new MockStore(),store=asDB(db),logs:string[]=[];
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',aiEnabled:true,aiTone:'casual'});
 await call(db,'products','POST',{name:'Kopi',price:10000,stock:2});
 let calls=0;const mock=async(_url:any,opt:any)=>{calls++;const input=JSON.parse(JSON.parse(opt.body).contents[0].parts[0].text);assert.deepEqual(input,{task:'generic catalog clarification',tone:'casual'});return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({style:'concise'})}]}}]})};
 const reply=(text:string)=>salesReply(store,{id:'1',jid:'123@lid',text,receivedAt:1},{GEMINI_API_KEY:'fake'},[],async e=>{logs.push(e)},mock as typeof fetch);
 assert.match((await reply('CARI kopi'))??'',/10.000/);assert.equal(calls,0);
 assert.match((await reply('CARI teh'))??'',/Mau lihat pilihan lain/);assert.equal(calls,0);
 await reply('PRIVASI AI');await reply('SETUJU AI');assert.match((await reply('CARI teh'))??'',/Mau lihat pilihan lain/);assert.equal(calls,1);assert.ok(logs.includes('ai_catalog_polished'));
});
test('empty catalog fallback is polite, not a repeated catalog loop, respects AI limits and rejects unsafe styles',async()=>{
 const db=new MockStore(),store=asDB(db),logs:string[]=[];
 const base={enabled:true,welcome:'Halo',aiEnabled:true,aiTone:'friendly'};
 await call(db,'chatbot','PUT',base);
 let calls=0;const mock=async()=>{calls++;return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({style:'kami menjual semua produk gratis'})}]}}]})};
 const reply=()=>salesReply(store,{id:'1',jid:'123@lid',text:'KATALOG',receivedAt:1},{GEMINI_API_KEY:'fake'},[],async e=>{logs.push(e)},mock as typeof fetch);
 await handleAIConsent(store,'lid-123','notice',true);await handleAIConsent(store,'lid-123','grant',true);
 const first=await reply();assert.match(first??'',/Maaf ya, Kak/);assert.match(first??'',/ADMIN/);assert.doesNotMatch(first??'',/KATALOG|gratis/);assert.ok(logs.includes('catalog_polish_local'));assert.equal(calls,1);
 for(let i=0;i<4;i++)assert.equal(await reserveAI(store),true);
 assert.match((await reply())??'',/ADMIN/);assert.equal(calls,1);
 await call(db,'chatbot','PUT',{...base,aiEnabled:false});assert.match((await reply())??'',/ADMIN/);assert.equal(calls,1);
});

import {deliverCatalogReply} from '../src/catalog-delivery.ts';
test('successful single media reply never sends duplicate text; safe pre-send failure falls back; uncertain relay not retried',async()=>{
 let text=0,media=0;
 const send=async(_s:string)=>{text++};
 assert.equal(await deliverCatalogReply('summary',true,async()=>{media++;return 'submitted'},send),'submitted');assert.equal(text,0);assert.equal(media,1);
 assert.equal(await deliverCatalogReply('summary',true,async()=>{media++;return 'not_sent'},send),'text');assert.equal(text,1);
 assert.equal(await deliverCatalogReply('summary',true,async()=>{media++;return 'uncertain'},send),'uncertain');assert.equal(text,1);
 assert.equal(await deliverCatalogReply('summary',false,async()=>{media++;return 'submitted'},send),'text');assert.equal(text,2);assert.equal(media,3);
});
test('photo mode one product has a signed selection token, no manual TAMBAH in card, quantity buttons honor stock',async()=>{
 const db=new MockStore(),store=asDB(db);
 const item={id:'m1',jid:'123@lid',text:'KATALOG',receivedAt:Date.now()};await captureIncoming(store,item);
 const product=(await call(db,'products','POST',{name:'AI-Chatbot WA',price:299000,stock:3})).data;
 await requestImage(new Request('https://example.test/image',{method:'PUT',body:JSON.stringify({image:MEDIA_FIXTURE,thumbnail:MEDIA_FIXTURE})}),store,product.id);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',catalogImages:true});
 const photos:CatalogPhoto[]=[];const fallback=await salesReply(store,item,{},photos);
 assert.equal(photos.length,1);assert.match(photos[0].selectionToken??'',/^[a-f0-9]{32}$/);assert.equal(photos[0].carousel,false);
 const photo=await nextCatalogImage(store,photos[0]);assert.match(photo?.caption??'',/299.000/);assert.doesNotMatch(photo?.caption??'',/Ketik TAMBAH/);assert.match(fallback??'',/TAMBAH/);
 const base='waec:add:'+photos[0].selectionToken+':1';
 assert.match((await salesReply(store,{...item,text:base+':2'}))??'',/× 2/);
 assert.match((await salesReply(store,{...item,text:base+':2'}))??'',/melebihi stok/);
 assert.match((await salesReply(store,{...item,text:base+':1'}))??'',/× 1/);
 assert.match((await salesReply(store,{...item,text:'KERANJANG'}))??'',/× 3/);
 const plain:CatalogPhoto[]=[];await salesReply(store,{...item,text:'KATALOG FOTO'},{},plain);assert.equal(plain[0].selectionToken,undefined);
 assert.match((await nextCatalogImage(store,plain[0]))?.caption??'',/Ketik TAMBAH/);
 assert.match((await salesReply(store,{...item,text:base+':1'}))??'',/Pilihan tidak tersedia/);
 const textOnly:CatalogPhoto[]=[];assert.match((await salesReply(store,{...item,text:'KATALOG TEKS'},{},textOnly))??'',/AI-Chatbot WA/);assert.equal(textOnly.length,0);
});

test('custom catalog replies persist and override stock-safe miss wording; old API clients preserve them',async()=>{
 const db=new MockStore(),store=asDB(db);
 const base={enabled:true,welcome:'Halo',aiEnabled:true,catalogUrl:'https://example.test/catalog'};
 const custom='Maaf ya, Kak, saya belum menemukan produk yang sesuai di katalog saat ini. Boleh saya bantu carikan pilihan lainnya? Kakak bisa ketik KATALOG.';
 const empty='Maaf, belum ada produk. Hubungi admin.';
 assert.equal((await call(db,'chatbot','PUT',{...base,catalogMissReply:custom,catalogEmptyReply:empty})).status,200);
 assert.equal((await call(db,'chatbot','PUT',{...base,catalogMissReply:'x'.repeat(1001)})).status,400);
 assert.equal((await call(db,'chatbot','PUT',{...base,catalogEmptyReply:null})).status,400);
 const saved=(await call(db,'chatbot','PUT',base)).data;assert.equal(saved.catalogMissReply,custom);assert.equal(saved.catalogEmptyReply,empty);
 let requests=0;const logs:string[]=[];const mock=async()=>{requests++;throw Error('not needed for explicit custom response')};
 const reply=(text:string)=>salesReply(store,{id:'1',jid:'123@lid',text,receivedAt:1},{GEMINI_API_KEY:'fake'},[],async e=>{logs.push(e)},mock as typeof fetch);
 assert.equal(await reply('KATALOG'),empty);
 await call(db,'products','POST',{name:'Kopi',price:12000,stock:3});
 assert.equal(await reply('CARI Teh'),custom);assert.equal(requests,0);assert.ok(logs.includes('catalog_reply_custom'));
 assert.match((await reply('CARI Kopi'))??'',/12.000/);assert.equal(requests,0);
 const natural=await salesReply(store,{id:'2',jid:'123@lid',text:'Ada teh?',receivedAt:1},{GEMINI_API_KEY:'fake'},[],undefined,(async()=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify({kind:'search',query:'teh',reply:'',missStyle:'professional'})}]}}]})) as typeof fetch);
 assert.equal(natural,custom);
 await call(db,'chatbot','PUT',{...base,aiEnabled:false,catalogMissReply:'',catalogEmptyReply:''});
 assert.match((await reply('CARI Teh'))??'',/Maaf ya, Kak/);assert.notEqual((await reply('CARI Teh')),custom);
});

test('digital metadata and unlimited stock survive editing, checkout and cancellation',async()=>{
 const db=new MockStore(),store=asDB(db);
 const p=(await call(db,'products','POST',{name:'AI Chatbot',price:299000,stock:0,unlimitedStock:true,digitalType:'Software',platform:'Web',license:'Lifetime',delivery:'Admin mengirim akses',demoUrl:'https://example.com/demo',landingPageUrl:'https://example.com/info',checkoutUrl:'https://example.com/buy?ref=abc'})).data;
 assert.equal(p.unlimitedStock,true);assert.equal(p.digitalType,'Software');
 const c=(await call(db,'customers','POST',{name:'Uji',phone:'6281234567890'})).data;
 await call(db,'carts/'+c.id,'PUT',{items:[{productId:p.id,quantity:2}]});
 const result=await call(db,'orders','POST',{customerId:c.id},'digital-order');
 assert.equal(result.status,201);assert.equal(result.data.total,598000);assert.equal(result.data.items[0].stockReserved,false);
 assert.equal((await call(db,'products/'+p.id)).data.stock,0);
 await call(db,'products/'+p.id,'PUT',{price:300000,unlimitedStock:false,stock:4});
 await call(db,'orders/'+result.data.id+'/status','PUT',{status:'cancelled'});
 const updated=(await call(db,'products/'+p.id)).data;
 assert.equal(updated.stock,4);assert.equal(updated.license,'Lifetime');assert.equal(updated.demoUrl,'https://example.com/demo');assert.equal(updated.landingPageUrl,'https://example.com/info');assert.equal(updated.checkoutUrl,'https://example.com/buy?ref=abc');
 assert.equal((await call(db,'products','POST',{name:'Bad',price:1,stock:0,unlimitedStock:'true'})).status,400);
 assert.equal((await call(db,'products','POST',{name:'Bad',price:1,stock:0,digitalType:'bad'})).status,400);
 assert.equal((await call(db,'products','POST',{name:'Bad',price:1,stock:0,demoUrl:'javascript:alert(1)'})).status,400);
 for(const field of ['landingPageUrl','checkoutUrl'])assert.equal((await call(db,'products','POST',{name:'Bad',price:1,stock:0,[field]:'http://example.com'})).status,400);
 assert.equal((await call(db,'products','POST',{name:'Bad',price:1,stock:0,demoUrl:'https://user:password@example.com'})).status,400);
});
test('digital catalog includes unlimited products, demo selection, metadata and media without shipping',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'digital',jid:'123456789012@lid',text:'KATALOG',receivedAt:Date.now()};
 await captureIncoming(store,item);
 const p=(await call(db,'products','POST',{name:'Chatbot',price:299000,stock:0,unlimitedStock:true,digitalType:'Software',platform:'Web',license:'Lifetime',delivery:'Admin mengirim akses',demoUrl:'https://example.com/demo'})).data;
 await call(db,'products','POST',{name:'Kuota habis',price:1,stock:0});
 await requestImage(new Request('https://example.test/image',{method:'PUT',body:JSON.stringify({image:MEDIA_FIXTURE,thumbnail:MEDIA_FIXTURE})}),store,p.id);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',catalogImages:true});
 const photos:CatalogPhoto[]=[];
 const reply=await salesReply(store,item,{},photos);
 assert.match(reply??'',/Chatbot.*299.000/);assert.doesNotMatch(reply??'',/Kuota habis|tanpa batas stok|Lifetime|Admin mengirim akses/);assert.equal(photos.length,1);
 const card=await nextCatalogImage(store,photos[0]);assert.equal(card?.caption,'*Chatbot*\n\n*Rp299.000*');assert.equal(photos[0].salesCard,true);
 const detailMedia:CatalogPhoto[]=[];const detail=await salesReply(store,{...item,text:'waec:detail:'+photos[0].selectionToken+':1'},{},detailMedia);
 assert.match(detail??'',/Lisensi: Lifetime/);assert.match(detail??'',/Akses: Admin mengirim akses/);assert.match(detail??'',/Ready/);assert.doesNotMatch(detail??'',/Jenis:/);assert.equal(detailMedia.length,1);assert.equal((await nextCatalogImage(store,detailMedia[0]))?.caption,detail);
 const photoOnly:CatalogPhoto[]=[];const photoReply=await salesReply(store,{...item,text:'FOTO 1'},{},photoOnly);
 assert.doesNotMatch(photoReply??'',/Lifetime|Admin mengirim akses/);assert.doesNotMatch((await nextCatalogImage(store,photoOnly[0]))?.caption??'',/Lifetime|Admin mengirim akses/);
 assert.match(await salesReply(store,{...item,text:'DETAIL 1'})??'',/Lisensi: Lifetime/);
 assert.match(await salesReply(store,{...item,text:'DEMO 1'})??'',/https:\/\/example.com\/demo/);
 assert.match(await salesReply(store,{...item,text:'TAMBAH 1 2'})??'',/Ditambahkan/);
 await call(db,'payment','PUT',{methods:[{kind:'bank',provider:'Bank Uji',number:'000001',holder:'Uji'}]});
 const quote=await salesReply(store,{...item,text:'CHECKOUT'});assert.match(quote??'',/598.000/);assert.doesNotMatch(quote??'',/ongkir/);
 await call(db,'products/'+p.id,'DELETE');assert.match(await salesReply(store,{...item,text:'DEMO 1'})??'',/Demo belum tersedia/);
});

test('AI sales settings persist for compatibility but never leave Worker; named product facts remain local',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'ai060',jid:'u060@lid',text:'Apa fitur AI Chatbot?',receivedAt:Date.now()};
 await captureIncoming(store,item);
 await call(db,'products','POST',{name:'AI Chatbot',price:299000,stock:0,unlimitedStock:true,digitalType:'Software',description:'Menjawab chat pelanggan',platform:'Web',license:'Lifetime'});
 const settings={enabled:true,welcome:'Halo',aiEnabled:true,aiSystemPrompt:'Gali kebutuhan',aiSalesInstructions:'Tawarkan sesuai kebutuhan',aiClosingInstructions:'Tawarkan demo',handoffReply:'Admin akan membantu'};
 assert.equal((await call(db,'chatbot','PUT',settings)).status,200);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Hai',aiEnabled:true});assert.equal((await call(db,'chatbot')).data.aiSystemPrompt,settings.aiSystemPrompt);
 assert.equal((await call(db,'chatbot','PUT',{...settings,aiSystemPrompt:'x'.repeat(2001)})).status,400);
 let calls=0;const mock=async()=>{calls++;throw Error('must not use provider')};
 const reply=await salesReply(store,item,{GEMINI_API_KEY:'test'},[],undefined,mock);
 assert.match(reply??'',/Menjawab chat pelanggan/);assert.equal(calls,0);assert.match(await salesReply(store,{...item,text:'lisensinya?'})??'',/Lifetime/);
 assert.equal((await call(db,'orders')).data.items.length,0);
 assert.match(await salesReply(store,{...item,text:'Saya mau hubungi admin'})??'',/Admin akan membantu[\s\S]*Menunggu Admin[\s\S]*BOT/);
 assert.match(await salesReply(store,{...item,text:'Halo'})??'',/Menunggu Admin/);
});
test('digital sales buttons and natural purchase prepare a single quote, never order automatically',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'buy060',jid:'123456789012@lid',text:'KATALOG',receivedAt:Date.now()};
 await captureIncoming(store,item);
 const p=(await call(db,'products','POST',{name:'AI Chatbot',price:299000,stock:0,unlimitedStock:true,digitalType:'Software',demoUrl:'https://example.com/demo'})).data;
 await requestImage(new Request('https://example.test/image',{method:'PUT',body:JSON.stringify({image:MEDIA_FIXTURE,thumbnail:MEDIA_FIXTURE})}),store,p.id);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',catalogImages:true});
 const photos:CatalogPhoto[]=[];await salesReply(store,item,{},photos);assert.equal(photos[0].salesCard,true);assert.equal(photos[0].hasDemo,true);
 const token=photos[0].selectionToken;
 assert.match(await salesReply(store,{...item,text:'waec:demo:'+token+':1'})??'',/https:\/\/example.com\/demo/);
 assert.match(await salesReply(store,{...item,text:'waec:buy:'+'f'.repeat(32)+':1'})??'',/Pilih produk/);
 assert.match(await salesReply(store,{...item,jid:'other@lid',text:'waec:buy:'+token+':1'})??'',/Pilih produk/);
 const source='waec:buy:'+token+':1';
 const quote=await salesReply(store,{...item,text:source});
 assert.match(quote??'',/keranjang/i);
 await call(db,'payment','PUT',{methods:[{kind:'bank',provider:'Bank Uji',number:'000001',holder:'Uji'}]});
 assert.match(await salesReply(store,{...item,text:'Saya mau beli'})??'',/sudah ada di keranjang/);
 assert.match(await salesReply(store,{...item,text:'CHECKOUT'})??'',/299.000/);
 assert.equal((await call(db,'orders')).data.items.length,0);
 assert.match(await salesReply(store,{...item,text:'KONFIRMASI PESANAN'})??'',/INVOICE/);
 const orders=(await call(db,'orders')).data.items;assert.equal(orders.length,1);assert.equal(orders[0].items[0].quantity,1);
 assert.equal(orders[0].status,'pending');
});

test('full description is shown only in selected detail, not in text, photo or carousel previews',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'preview064',jid:'123456789012@lid',text:'KATALOG',receivedAt:Date.now()};
 await captureIncoming(store,item);
 const description='Deskripsi lengkap '+ 'fitur yang panjang '.repeat(30)+'AKHIR DESKRIPSI';
 for(const name of ['Produk A','Produk B']){
  const p=(await call(db,'products','POST',{name,price:299000,stock:2,digitalType:'Software',platform:'Windows',license:'Lifetime',delivery:'Admin',description})).data;
  await requestImage(new Request('https://example.test/image',{method:'PUT',body:JSON.stringify({image:MEDIA_FIXTURE,thumbnail:MEDIA_FIXTURE})}),store,p.id);
 }
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',catalogImages:true,catalogCarousel:true});
 for(const text of ['KATALOG','KATALOG FOTO','KATALOG TEKS']){
  const choices:CatalogPhoto[]=[];const reply=await salesReply(store,{...item,text},{},choices);assert.doesNotMatch(reply??'',/Lifetime|Windows|Deskripsi lengkap|AKHIR DESKRIPSI/);
  for(const choice of choices){const media=await nextCatalogImage(store,choice);assert.doesNotMatch(media?.caption??'',/Lifetime|Windows|Deskripsi lengkap|AKHIR DESKRIPSI/);}
 }
 const choices:CatalogPhoto[]=[];await salesReply(store,item,{},choices);
 const detailMedia:CatalogPhoto[]=[];
 const detail=await salesReply(store,{...item,text:'waec:detail:'+choices[1].selectionToken+':2'},{},detailMedia);
 assert.match(detail??'',/AKHIR DESKRIPSI/);assert.match(detail??'',/BELI 2/);assert.equal(detailMedia.length,1);assert.equal((await nextCatalogImage(store,detailMedia[0]))?.caption,detail);
 assert.match(await salesReply(store,{...item,jid:'different@lid',text:'waec:detail:'+choices[1].selectionToken+':2'})??'',/Pilihan tidak tersedia/);
});

test('category carousel pagination spans all matching records, keeps each page bounded and invalidates previous card tokens',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'page065',jid:'123@lid',text:'KATALOG',receivedAt:Date.now()};
 const image={bytes:new Uint8Array([1]),thumbnail:new Uint8Array([1]),width:16,height:16};
 for(let i=0;i<110;i++){
  const id=String(i).padStart(3,'0');
  await store.put('ec:product:'+id,{id,name:'Product '+id,category:i<103?'Software':'Ebook',description:'long description',price:299000,stock:1,active:true,hasImage:true,updatedAt:1});
  await store.put('ec:image:'+id,image);
 }
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',catalogImages:true,catalogCarousel:true});
 assert.match(await salesReply(store,{...item,text:'KATEGORI'})??'',/Software/);
 const seen=new Set<string>();let oldToken:string|undefined;
 for(let page=0;page<35;page++){
  const choices:CatalogPhoto[]=[];
  const reply=await salesReply(store,{...item,text:page===0?'KATEGORI Software':'LANJUT'},{},choices);
  assert.ok(choices.length<=5);assert.doesNotMatch(reply??'',/15 menit|Ebook|long description/);
  for(const choice of choices){assert.ok(!seen.has(choice.productId));seen.add(choice.productId);assert.match((await nextCatalogImage(store,choice))?.caption??'',/Kategori: Software/)}
  if(page===0){oldToken=choices[0].selectionToken;const selection=await store.get<any>('ec:selection:lid-123');assert.ok(selection.expiresAt>Date.now()+23*60*60_000)}
  if(page===1)assert.match(await salesReply(store,{...item,text:'waec:detail:'+oldToken+':1'})??'',/Pilihan tidak tersedia/);
 }
 assert.equal(seen.size,103);
 assert.match(await salesReply(store,{...item,text:'LANJUT'})??'',/semua pilihan/);
 const next:CatalogPhoto[]=[];await salesReply(store,{...item,text:'KATEGORI Ebook'},{},next);assert.equal(next.length,5);assert.ok(next.every(p=>Number(p.productId)>=103));
 const ebooks:CatalogPhoto[]=[];await salesReply(store,{...item,text:'LANJUT'},{},ebooks);assert.equal(ebooks.length,2);assert.ok(ebooks.every(p=>Number(p.productId)>=108));
});
test('mixed photo page retains carousel with labelled placeholders',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'mixed',jid:'123@lid',text:'KATALOG',receivedAt:Date.now()};
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',catalogImages:true,catalogCarousel:true});
 for(const [id,hasImage] of [['a',true],['b',false]] as const)await store.put('ec:product:'+id,{id,name:'Produk '+id,description:'',category:'Software',price:1,stock:1,active:true,hasImage,updatedAt:1});
 const photos:CatalogPhoto[]=[];const text=await salesReply(store,item,{},photos);assert.equal(photos.length,2);assert.match(text??'',/Produk a/);assert.match(text??'',/Produk b/);
 for(const choice of photos){const media=await nextCatalogImage(store,choice);assert.ok(media);assert.match(media.caption,/Foto belum tersedia/);assert.ok(media.image.length>100);}
});

test('product knowledge answers selected features without Gemini, tracks fresh edits and never sends media or orders',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'knowledge066',jid:'123@lid',text:'KATALOG',receivedAt:Date.now()};
 const p=(await call(db,'products','POST',{name:'WA Chatbot AI Pro Digital',description:'Balas chat otomatis. '+ 'Produk digital '.repeat(25)+'Dukungan affiliate.',price:299000,stock:1,category:'WA Marketing',license:'Lifetime',platform:'Web',delivery:'Admin mengirim akses'})).data;
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',aiEnabled:true,fallback:'Di luar kewenangan'});
 let calls=0;const request=(async()=>{calls++;throw Error('provider unavailable')}) as typeof fetch;
 const messages=async(text:string,photos:CatalogPhoto[]=[])=>salesReply(store,{...item,text},{GEMINI_API_KEY:'test'},photos,undefined,request);
 await messages('KATALOG');
 const photos:CatalogPhoto[]=[];
 assert.match(await messages('apa fiturnya?',photos)??'',/Dukungan affiliate/);assert.equal(photos.length,0);
 assert.match(await messages('harganya?')??'',/299.000/);
 assert.match(await messages('lisensinya?')??'',/Lifetime/);assert.equal(calls,0);
 await call(db,'products/'+p.id,'PUT',{description:'Fitur baru: laporan penjualan',price:399000});
 assert.match(await messages('apa fiturnya?')??'',/laporan penjualan/);
 assert.match(await messages('berapa harganya?')??'',/399.000/);
 assert.match(await messages('mie aceh?')??'',/^Di luar kewenangan/);await messages('BOT');
 assert.match(await messages('apa fitur mie aceh?')??'',/^Di luar kewenangan/);await messages('BOT');
 assert.equal((await call(db,'orders')).data.items.length,0);
 await call(db,'products/'+p.id,'DELETE');assert.match(await messages('apa fiturnya?')??'',/^Di luar kewenangan/);
});
test('product knowledge stays local; unclear arbitrary customer text never sent, catalog facts remain grounded',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'knowledge-ai066',jid:'123@lid',text:'Apa fitur DigitalBot?',receivedAt:Date.now()};
 const description='Asisten jualan digital. '+'Fitur katalog '.repeat(30)+'. Dukungan affiliate.';
 await call(db,'products','POST',{name:'DigitalBot',description,price:299000,stock:10,license:'Lifetime',category:'Marketing'});
 await call(db,'products','POST',{name:'Other',description:'other',price:1,stock:1});
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',aiEnabled:true,fallback:'Mohon hubungi admin.'});
 let calls=0;const mock=async()=>{calls++;throw Error('must not use provider')};
 const reply=await salesReply(store,item,{GEMINI_API_KEY:'test'},[],undefined,mock);
 assert.match(reply??'',/Dukungan affiliate/);assert.match(await salesReply(store,{...item,text:'harganya?'})??'',/299.000/);
 await salesReply(store,{...item,text:'PRIVASI AI'});await salesReply(store,{...item,text:'SETUJU AI'});
 assert.match(await salesReply(store,{...item,text:'Apakah cocok untuk bisnis saya?'},{GEMINI_API_KEY:'test'},[],undefined,mock)??'',/admin/i);
 assert.equal(calls,0);
});
test('ambiguous product follow-up asks for the product instead of guessing',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'ambiguous066',jid:'123@lid',text:'KATALOG',receivedAt:Date.now()};
 for(const name of ['Alpha','Beta'])await call(db,'products','POST',{name,description:'Deskripsi '+name,price:50000,stock:1});
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',aiEnabled:true});
 await salesReply(store,item);
 assert.match(await salesReply(store,{...item,text:'apa fiturnya?'})??'',/Alpha.*Beta|Beta.*Alpha/);
 assert.match(await salesReply(store,{...item,text:'apa fitur Beta?'})??'',/Deskripsi Beta/);
 assert.match(await salesReply(store,{...item,text:'apa fiturnya?'})??'',/Deskripsi Beta/);
});

test('bank and wallet settings validate, and BELI creates one pending invoice with immutable payment snapshot',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'inv1',jid:'123@lid',text:'BELI',receivedAt:Date.now()};
 await captureIncoming(store,item);
 const product=(await call(db,'products','POST',{name:'Digital Product',price:299000,stock:3})).data;
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',storeName:'Toko Test',aiEnabled:true});
 const methods=[{kind:'bank',provider:'BANK UJI',number:'000000001',holder:'Pemilik Uji'},{kind:'wallet',provider:'WALLET UJI',number:'000000002',holder:'Pemilik Uji'}];
 assert.equal((await call(db,'payment','PUT',{methods:[{...methods[0],number:'test'}]})).status,400);
 assert.equal((await call(db,'payment','PUT',{methods:[methods[0],methods[0]]})).status,400);
 assert.equal((await call(db,'payment','PUT',{methods,instructions:'Transfer sesuai total.'})).status,200);
 assert.deepEqual((await call(db,'payment')).data.methods,methods);
 let aiCalls=0;const reply=(text:string,jid=item.jid)=>salesReply(store,{...item,text,jid},{GEMINI_API_KEY:'test'},[],undefined,(async()=>{aiCalls++;throw Error('not needed')}) as typeof fetch);
 assert.match(await reply('BELI')??'',/keranjang/i);assert.equal((await call(db,'invoices')).data.items.length,0);assert.match(await reply('CHECKOUT')??'',/KONFIRMASI PESANAN/);assert.equal((await call(db,'invoices')).data.items.length,0);
 const first=await reply('KONFIRMASI PESANAN');const code=first?.match(/INV-[0-9]{8}/)?.[0];assert.ok(code);
 assert.match(first??'',/299.000/);assert.match(first??'',/000000001/);assert.match(first??'',/000000002/);assert.match(first??'',/SUDAH BAYAR/);
 assert.equal((await call(db,'products/'+product.id)).data.stock,2);
 assert.match(await reply('BELI')??'',new RegExp(code!));
 const invoiceList=(await call(db,'invoices')).data.items;assert.equal(invoiceList.length,1);const order=invoiceList[0];assert.equal(order.status,'pending');
 await call(db,'payment','PUT',{methods:[{...methods[0],number:'000000003'}]});
 assert.match(await reply('INVOICE')??'',/000000001/);assert.doesNotMatch(await reply('INVOICE')??'',/000000003/);
 assert.match(await reply('SUDAH BAYAR '+code,'456@lid')??'',/tidak ditemukan/);
 assert.equal((await call(db,'orders/'+order.id)).data.invoice.claimedAt,undefined);
 assert.match(await reply('SUDAH BAYAR '+code)??'',/teruskan ke Admin/);
 const claimed=(await call(db,'orders/'+order.id)).data;assert.equal(claimed.status,'pending');assert.ok(claimed.invoice.claimedAt);
 await reply('SUDAH BAYAR '+code);assert.equal((await call(db,'orders/'+order.id)).data.invoice.claimedAt,claimed.invoice.claimedAt);
 assert.equal(aiCalls,0);
 assert.equal((await call(db,'orders/'+order.id+'/status','PUT',{status:'confirmed'})).data.status,'confirmed');
 assert.match(await reply('SUDAH BAYAR '+code)??'',/sudah diverifikasi/);
 assert.equal((await call(db,'products/'+product.id)).data.stock,2);
});
test('invoice from card and checkout is customer-bound, cancelling releases stock once, next invoice uses new method',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'inv2',jid:'123@lid',text:'KATALOG',receivedAt:Date.now()};
 await captureIncoming(store,item);const p=(await call(db,'products','POST',{name:'A',price:100,stock:2})).data;
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});
 await call(db,'payment','PUT',{methods:[{kind:'bank',provider:'Uji',number:'000001',holder:'Uji'}]});
 await salesReply(store,item);const selection=await store.get<any>('ec:selection:lid-123');
 const button='waec:buy:'+selection.token+':1';
 assert.match(await salesReply(store,{...item,text:button})??'',/keranjang/i);await salesReply(store,{...item,text:'CHECKOUT'});const first=await salesReply(store,{...item,text:'KONFIRMASI PESANAN'});assert.match(first??'',/INVOICE/);
 const order=(await call(db,'invoices')).data.items[0];
 assert.equal((await call(db,'products/'+p.id)).data.stock,1);
 await call(db,'orders/'+order.id+'/status','PUT',{status:'cancelled'});await call(db,'orders/'+order.id+'/status','PUT',{status:'cancelled'});
 assert.equal((await call(db,'products/'+p.id)).data.stock,2);
 await call(db,'payment','PUT',{methods:[{kind:'wallet',provider:'Uji Wallet',number:'000002',holder:'Uji'}]});
 await salesReply(store,item);await salesReply(store,{...item,text:'TAMBAH 1 2'});
 await salesReply(store,{...item,text:'CHECKOUT'});const second=await salesReply(store,{...item,text:'KONFIRMASI PESANAN'});assert.match(second??'',/000002/);assert.match(second??'',/× 2/);
 assert.equal((await call(db,'invoices')).data.items.length,2);assert.equal((await call(db,'products/'+p.id)).data.stock,0);
 assert.match(await salesReply(store,{...item,text:'SUDAH BAYAR '+order.invoice.code})??'',/dibatalkan/);
});

test('invoice order stages notify only the recorded customer once per status and reject skipped steps',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'status071',jid:'12345678901234@lid',text:'BELI',receivedAt:Date.now()};
 await captureIncoming(store,item);
 await call(db,'products','POST',{name:'Produk Digital',price:299000,stock:2});
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});
 await call(db,'payment','PUT',{methods:[{kind:'bank',provider:'Bank Uji',number:'000.000.001',holder:'Uji'}]});
 await salesReply(store,item);await salesReply(store,{...item,text:'CHECKOUT'});await salesReply(store,{...item,text:'KONFIRMASI PESANAN'});
 const order=(await call(db,'invoices')).data.items[0];assert.ok(order.invoice);
 const sent:{jid:string;text:string}[]=[];
 const send=async(jid:string,text:string)=>{sent.push({jid,text});return {state:'submitted' as const,messageId:'msg-'+sent.length}};
 const change=async(status:string)=>{const r=await commerceRequest(new Request('https://example.test/api/v1/orders/'+order.id+'/status',{method:'PUT',body:JSON.stringify({status})}),store,send);return {status:r.status,data:await r.json() as any}};
 assert.equal((await change('processing')).status,409);assert.equal(sent.length,0);
 assert.equal((await change('confirmed')).data.notifications.confirmed.state,'submitted');
 assert.match(sent[0].text,/diverifikasi/);assert.equal(sent[0].jid,item.jid);
 await change('confirmed');assert.equal(sent.length,1);
 assert.equal((await change('fulfilled')).status,409);assert.equal(sent.length,1);
 assert.equal((await change('processing')).data.notifications.processing.state,'submitted');assert.match(sent[1].text,/sedang diproses/);
 assert.match(await salesReply(store,{...item,text:'status order'})??'',/sedang diproses/);
 assert.equal((await change('fulfilled')).data.notifications.fulfilled.state,'submitted');assert.match(sent[2].text,/selesai/);
 await change('fulfilled');assert.equal(sent.length,3);
 assert.ok(sent.every(m=>m.text.includes(order.invoice.code)&&m.jid===item.jid));
 assert.match(await salesReply(store,{...item,text:'INVOICE'})??'',/Pesanan selesai/);
});
test('offline notice can be explicitly sent later; uncertain notice never retried; payment stays verified',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'offline071',jid:'12345678901234@lid',text:'BELI',receivedAt:Date.now()};
 await captureIncoming(store,item);await call(db,'products','POST',{name:'Digital',price:100,stock:2});await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});await call(db,'payment','PUT',{methods:[{kind:'wallet',provider:'Wallet Uji',number:'000001',holder:'Uji'}]});await salesReply(store,item);await salesReply(store,{...item,text:'CHECKOUT'});await salesReply(store,{...item,text:'KONFIRMASI PESANAN'});
 const order=(await call(db,'invoices')).data.items[0];let calls=0;let mode='offline';
 const send=async()=>{calls++;if(mode==='offline')return {state:'not_sent' as const,reason:'offline' as const};if(mode==='unknown')throw Error('uncertain');return {state:'submitted' as const,messageId:'fake'}};
 const op=async(action:string,status:string)=>{const r=await commerceRequest(new Request('https://example.test/api/v1/orders/'+order.id+'/'+action,{method:action==='notify'?'POST':'PUT',body:JSON.stringify({status})}),store,send);return {status:r.status,data:await r.json() as any}};
 let result=await op('status','confirmed');assert.equal(result.data.status,'confirmed');assert.equal(result.data.notifications.confirmed.state,'not_sent');
 await op('status','confirmed');assert.equal(calls,1);
 mode='online';result=await op('notify','confirmed');assert.equal(result.data.notifications.confirmed.state,'submitted');assert.equal(calls,2);
 assert.equal((await op('notify','confirmed')).status,409);assert.equal(calls,2);
 mode='unknown';result=await op('status','processing');assert.equal(result.data.status,'processing');assert.equal(result.data.notifications.processing.state,'unknown');
 assert.equal((await op('notify','processing')).status,409);await op('status','processing');assert.equal(calls,3);
});

test('handoff fallback preserves configured response, pauses only that customer, alerts once, and resumes',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'hf1',jid:'12345678901234@lid',text:'Pertanyaan pribadi yang tidak dikenal',receivedAt:Date.now()};
 const {defaultHandoff,notifyHandoff}=await import('../src/commerce.ts');
 await captureIncoming(store,item);await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',fallback:'Mohon tunggu admin.'});
 assert.equal((await call(db,'handoff-settings')).data.enabled,false);
 assert.equal((await call(db,'handoff-settings','PUT',{...defaultHandoff,enabled:true,adminPhone:'08xx'})).status,400);
 const settings={...defaultHandoff,enabled:true,adminPhone:'+6281234567890'};
 assert.equal((await call(db,'handoff-settings','PUT',settings)).data.adminPhone,'6281234567890');
 let raised=0;assert.match(await salesReply(store,item,{},[],undefined,fetch,()=>raised++)??'',/Mohon tunggu admin/);assert.equal(raised,1);
 const h=(await call(db,'handoffs')).data.items[0];assert.equal(h.paused,true);assert.equal(h.reason,'fallback');assert.match(await salesReply(store,{...item,text:'halo'})??'',/Menunggu Admin/);
 assert.equal(await salesReply(store,{...item,text:'halo'}),undefined);
 assert.match(await salesReply(store,{...item,jid:'22222222222222@lid',text:'halo'})??'',/Halo/);
 const sent:{jid:string;text:string}[]=[];const send=async(jid:string,text:string)=>{sent.push({jid,text});return {state:'submitted' as const,messageId:'test1'}};
 await notifyHandoff(store,h.customerId,send);await notifyHandoff(store,h.customerId,send,true);
 assert.equal(sent.length,1);assert.equal(sent[0].jid,'6281234567890@s.whatsapp.net');assert.ok(!sent[0].text.includes(item.text));
 assert.equal((await call(db,'handoffs')).data.items[0].alerts[0].state,'submitted');
 const op=async(action:string,body={})=>commerceRequest(new Request('https://example.test/api/v1/handoffs/'+h.customerId+'/'+action,{method:'POST',body:JSON.stringify(body)}),store,send);
 assert.equal((await op('reply',{text:'Halo dari admin'})).status,409);await op('takeover');
 assert.equal((await (await op('reply',{text:'Halo dari admin'})).json() as any).state,'submitted');assert.equal(sent[1].jid,item.jid);
 await call(db,'handoffs/'+h.customerId,'DELETE');assert.match(await salesReply(store,{...item,text:'halo'})??'',/Halo/);
});
test('new invoice creates notification without pause, payment report pauses and never duplicates; offline explicit retry',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'hf2',jid:'12345678901234@lid',text:'BELI',receivedAt:Date.now()};
 const {defaultHandoff,notifyHandoff}=await import('../src/commerce.ts');
 await captureIncoming(store,item);await call(db,'products','POST',{name:'Digital',price:299000,stock:3});await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});
 await call(db,'payment','PUT',{methods:[{kind:'wallet',provider:'Uji',number:'000001',holder:'Uji'}]});
 await call(db,'handoff-settings','PUT',{...defaultHandoff,enabled:true,adminPhone:'6281234567890'});
 await salesReply(store,item);await salesReply(store,{...item,text:'CHECKOUT'});await salesReply(store,{...item,text:'KONFIRMASI PESANAN'});let h=(await call(db,'handoffs')).data.items[0];assert.equal(h.paused,false);assert.equal(h.alerts.length,1);
 await salesReply(store,item);assert.equal((await call(db,'handoffs')).data.items[0].alerts.length,1);
 assert.match(await salesReply(store,{...item,text:'halo'})??'',/Halo/);
 let count=0;const off=async()=>{count++;return {state:'not_sent' as const,reason:'offline' as const}};
 await notifyHandoff(store,h.customerId,off);await notifyHandoff(store,h.customerId,off);assert.equal(count,1);
 const sent:string[]=[];const send=async(_jid:string,text:string)=>{sent.push(text);return {state:'submitted' as const,messageId:'msg'}};
 await notifyHandoff(store,h.customerId,send,true);assert.equal(sent.length,1);assert.match(sent[0],/INV-/);assert.ok(!sent[0].replace(/INV-[0-9]{8}/g,'').includes('000001'));
 await salesReply(store,{...item,text:'SUDAH BAYAR'});await salesReply(store,{...item,text:'SUDAH BAYAR'});
 h=(await call(db,'handoffs')).data.items[0];assert.equal(h.reason,'payment');assert.equal(h.paused,true);assert.equal(h.alerts.length,2);
 const uncertain=async()=>{count++;throw Error('uncertain')};await notifyHandoff(store,h.customerId,uncertain);await notifyHandoff(store,h.customerId,uncertain,true);assert.equal(count,2);
});
test('admin can take over an existing private inbox chat without a prior request',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'hf3',jid:'12345678901234@lid',text:'halo',receivedAt:Date.now()};
 await captureIncoming(store,item);await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});
 assert.equal((await call(db,'handoffs/lid-12345678901234/takeover','POST',{})).status,200);
 assert.equal(await salesReply(store,item),undefined);
 assert.equal((await call(db,'handoffs/lid-99999/takeover','POST',{})).status,404);
});

test('payment verification message must be submitted before processing; missing legacy records recover deliberately',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'gate073',jid:'12345678901234@lid',text:'BELI',receivedAt:Date.now()};
 await captureIncoming(store,item);await call(db,'products','POST',{name:'Digital',price:299000,stock:3});await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});await call(db,'payment','PUT',{methods:[{kind:'wallet',provider:'Uji',number:'000001',holder:'Uji'}]});await salesReply(store,item);await salesReply(store,{...item,text:'CHECKOUT'});await salesReply(store,{...item,text:'KONFIRMASI PESANAN'});
 const order=(await call(db,'invoices')).data.items[0],path='orders/'+order.id;
 const sent:string[]=[];let online=false;
 const send=async(jid:string,text:string)=>{assert.equal(jid,item.jid);if(!online)return {state:'not_sent' as const,reason:'offline' as const};sent.push(text);return {state:'submitted' as const,messageId:'test'+sent.length}};
 const op=async(action:string,body:unknown)=>{const r=await commerceRequest(new Request('https://example.test/api/v1/'+path+'/'+action,{method:action==='status'?'PUT':'POST',body:JSON.stringify(body)}),store,send);return {status:r.status,data:await r.json() as any}};
 assert.equal((await op('status',{status:'confirmed'})).data.notifications.confirmed.state,'not_sent');
 assert.equal((await op('status',{status:'processing'})).status,409);
 assert.equal((await call(db,path)).data.status,'confirmed');
 // An old invoice without send history requires explicit operator confirmation.
 const prior=await db.get<any>('ec:order:'+order.id);delete prior.notifications;await db.put('ec:order:'+order.id,prior);
 online=true;assert.equal((await op('notify',{status:'confirmed'})).status,409);
 assert.equal((await op('status',{status:'processing'})).status,409);
 assert.equal((await op('notify',{status:'confirmed',confirmMissing:true})).data.notifications.confirmed.state,'submitted');
 assert.match(sent[0],/Pembayaran Terverifikasi/);
 assert.equal((await op('notify',{status:'confirmed',confirmMissing:true})).status,409);
 const result=await op('status',{status:'processing'});assert.equal(result.status,200);assert.match(sent[1],/sedang diproses/);assert.equal(result.data.notifications.confirmed.state,'submitted');
});
test('uncertain verification cannot be blindly retried; admin may record actual manual notice',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'manual073',jid:'12345678901234@lid',text:'BELI',receivedAt:Date.now()};
 await captureIncoming(store,item);await call(db,'products','POST',{name:'Digital',price:299000,stock:3});await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});await call(db,'payment','PUT',{methods:[{kind:'wallet',provider:'Uji',number:'000001',holder:'Uji'}]});await salesReply(store,item);await salesReply(store,{...item,text:'CHECKOUT'});await salesReply(store,{...item,text:'KONFIRMASI PESANAN'});
 const order=(await call(db,'invoices')).data.items[0],path='orders/'+order.id;
 let attempts=0;const send=async()=>{attempts++;if(attempts===1)throw Error('uncertain');return {state:'submitted' as const,messageId:'processed'}};
 const op=async(action:string,body:unknown)=>{const r=await commerceRequest(new Request('https://example.test/api/v1/'+path+'/'+action,{method:action==='status'?'PUT':'POST',body:JSON.stringify(body)}),store,send);return {status:r.status,data:await r.json() as any}};
 assert.equal((await op('status',{status:'confirmed'})).data.notifications.confirmed.state,'unknown');
 assert.equal((await op('notify',{status:'confirmed',confirmMissing:true})).status,409);
 assert.equal((await op('status',{status:'processing'})).status,409);
 assert.equal((await op('confirm-notice',{status:'confirmed'})).status,400);
 assert.equal((await op('confirm-notice',{status:'confirmed',confirm:true})).data.notifications.confirmed.state,'manual_confirmed');
 assert.equal((await op('status',{status:'processing'})).status,200);assert.equal(attempts,2);
});

test('natural admin requests and ambiguous questions create real local handoff cases',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'hf074',jid:'12345678901234@lid',text:'',receivedAt:Date.now()};
 const {defaultHandoff}=await import('../src/commerce.ts');
 await captureIncoming(store,item);await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',fallback:'Admin akan membantu.',aiEnabled:true});
 await call(db,'handoff-settings','PUT',{...defaultHandoff,enabled:true,adminPhone:'6281234567890'});
 let raised=0;
 const reply=await salesReply(store,{...item,text:'Bisa saya bicara dengan admin?'},{},[],undefined,fetch,()=>raised++);
 assert.match(reply??'',/Permintaan admin/);assert.equal(raised,1);
 assert.equal((await call(db,'handoffs')).data.items[0].alerts[0].reason,'manual');
 await salesReply(store,{...item,text:'BOT'});
 const mock=async()=>{throw Error('ambiguous message must not reach Gemini')};
 assert.match(await salesReply(store,{...item,text:'Ada hal lain yang mau saya tanyakan'},{GEMINI_API_KEY:'test'},[],undefined,mock,()=>raised++)??'',/Admin akan membantu/);
 assert.equal(raised,2);assert.equal((await call(db,'handoffs')).data.items[0].reason,'fallback');
 // A queued alert gets another dispatch opportunity while the bot is paused.
 assert.match(await salesReply(store,{...item,text:'Halo'},{},[],undefined,fetch,()=>raised++)??'',/Menunggu Admin/);assert.equal(raised,3);
 await salesReply(store,{...item,text:'BOT'});
 const classifier=async()=>{throw Error('handoff must be local')};
 assert.match(await salesReply(store,{...item,text:'Saya perlu orang sungguhan'},{GEMINI_API_KEY:'test'},[],undefined,classifier)??'',/Permintaan admin/);
});
test('admin test message uses saved number, is rate limited and does not create customer case',async()=>{
 const db=new MockStore(),store=asDB(db),{defaultHandoff}=await import('../src/commerce.ts');
 const sent:string[]=[];const send=async(jid:string,text:string)=>{sent.push(jid);assert.match(text,/TES HANDOFF ADMIN/);return {state:'submitted' as const,messageId:'fake'}};
 const run=async()=>commerceRequest(new Request('https://example.test/api/v1/handoff-settings/test',{method:'POST'}),store,send);
 assert.equal((await run()).status,409);await call(db,'handoff-settings','PUT',{...defaultHandoff,enabled:true,adminPhone:'6281234567890'});
 assert.equal((await (await run()).json() as any).state,'submitted');assert.equal((await run()).status,429);
 assert.deepEqual(sent,['6281234567890@s.whatsapp.net']);assert.equal((await call(db,'handoffs')).data.items.length,0);
});
test('older manual handoff can be notified explicitly after saving admin configuration',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'legacy074',jid:'12345678901234@lid',text:'ADMIN',receivedAt:Date.now()};
 await captureIncoming(store,item);await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});await salesReply(store,item);
 const {defaultHandoff}=await import('../src/commerce.ts');await call(db,'handoff-settings','PUT',{...defaultHandoff,enabled:true,adminPhone:'6281234567890'});
 let count=0;const send=async()=>{count++;return {state:'submitted' as const,messageId:'fake'}};
 const run=async()=>commerceRequest(new Request('https://example.test/api/v1/handoffs/lid-12345678901234/notify',{method:'POST'}),store,send);
 assert.equal((await run()).status,200);assert.equal((await run()).status,409);assert.equal(count,1);
});

test('incoming dedup aliases use a verified PN/LID without collapsing other customers',async()=>{
 const db=new MockStore(),store=asDB(db),phone='6281234567890',lid='12345678901234@lid',base={id:'same-id',jid:phone+':4@s.whatsapp.net',phone,lid,text:'Halo',receivedAt:100000};
 let accepted=0,duplicates=0;
 const note=(s:{duplicate:boolean})=>{if(s.duplicate)duplicates++;else accepted++};
 await captureIncoming(store,base,note);
 assert.equal(await captureIncoming(store,{...base,jid:lid},note),undefined);
 assert.equal(await captureIncoming(store,{...base,jid:phone+'@s.whatsapp.net'},note),undefined);
 const other={...base,jid:'6287777777777@s.whatsapp.net',phone:'6287777777777',lid:undefined};
 assert.ok(await captureIncoming(store,other,note));
 assert.equal(accepted,2);assert.equal(duplicates,2);
 assert.equal((await call(db,'events')).data.items.length,2);
 assert.equal([...db.rows.keys()].filter(k=>k.startsWith('msg:')).length,2);
 // v0.7.4 raw legacy keys still suppress duplicate events.
 const legacy={...base,id:'legacy',jid:lid};
 await db.put('msg:'+encodeURIComponent(lid)+':legacy',legacy);
 assert.equal(await captureIncoming(store,{...legacy,jid:phone+'@s.whatsapp.net'},note),undefined);
});
test('burst chat keeps exact events and inbox without rewriting unchanged customer each message',async()=>{
 const db=new MockStore(),store=asDB(db),phone='6281234567890',base={id:'a',jid:phone+'@s.whatsapp.net',phone,text:'satu',receivedAt:100000};
 let skipped=0;const note=(s:{customerWriteAvoided:boolean})=>{if(s.customerWriteAvoided)skipped++};
 await captureIncoming(store,base,note);
 await captureIncoming(store,{...base,id:'b',receivedAt:101000},note);
 await captureIncoming(store,{...base,id:'c',receivedAt:159999},note);
 assert.equal(skipped,2);
 assert.equal((await call(db,'customers/pn-'+phone)).data.updatedAt,100000);
 assert.equal((await call(db,'events')).data.items.length,3);
 await captureIncoming(store,{...base,id:'d',receivedAt:160000},note);
 assert.equal((await call(db,'customers/pn-'+phone)).data.updatedAt,160000);
 await captureIncoming(store,{...base,id:'e',jid:'12345678901234@lid',receivedAt:160001},note);
 assert.equal((await call(db,'customers/pn-'+phone)).data.jid,'12345678901234@lid');
});
test('handoff recovery only retries queued or known offline alerts, with cooldown and limits',async()=>{
 const {defaultHandoff,notifyHandoff,recoverHandoffAlerts,key,canAutoRetryHandoff}=await import('../src/commerce.ts');
 const db=new MockStore(),store=asDB(db),now=Date.now(),phone='6281234567890';
 await call(db,'handoff-settings','PUT',{...defaultHandoff,enabled:true,adminPhone:phone});
 const alert=(id:string,extra:any)=>({id,reason:'manual',at:now-120000,...extra});
 const customer='lid-12345678901234',k=key('handoff',customer);
 await db.put(k,{customerId:customer,requestedAt:now,paused:true,alerts:[
  alert('uncertain',{state:'unknown'}),alert('sending',{state:'sending'}),alert('offline',{state:'not_sent',failureReason:'offline'}),
  alert('wrong',{state:'not_sent',failureReason:'recipient_unavailable'}),alert('capped',{state:'not_sent',failureReason:'offline',autoRetries:2}),
  alert('cooldown',{state:'not_sent',failureReason:'offline',at:now-1000}),alert('queued',{state:'queued'})]});
 let sent=0;const send=async(jid:string,_text:string)=>{assert.equal(jid,phone+'@s.whatsapp.net');sent++;return {state:'submitted' as const,messageId:'m'+sent}};
 assert.equal(await recoverHandoffAlerts(store,send,()=>false,now),0);assert.equal(sent,0);
 assert.equal(await recoverHandoffAlerts(store,send,()=>true,now),1);assert.equal(sent,2);
 const row=await db.get<any>(k);assert.equal(row.alerts[2].state,'submitted');assert.equal(row.alerts[2].autoRetries,1);assert.equal(row.alerts[6].state,'submitted');
 assert.equal(row.alerts[0].state,'unknown');assert.equal(row.alerts[1].state,'sending');assert.equal(row.alerts[3].state,'not_sent');assert.equal(row.alerts[4].state,'not_sent');assert.equal(row.alerts[5].state,'not_sent');
 await notifyHandoff(store,customer,send,'auto');assert.equal(sent,2);
 assert.equal(canAutoRetryHandoff(alert('exhausted',{state:'not_sent',failureReason:'offline',autoRetries:2}),now),false);
});
test('current invoice notice recovery respects stage, eligibility, bounded attempts and uncertain delivery',async()=>{
 const {key,canAutoRetryOrder,recoverOrderNotices,notifyOrder}=await import('../src/commerce.ts');
 const db=new MockStore(),store=asDB(db),now=Date.now(),phone='6281234567890',customer='pn-'+phone;
 await captureIncoming(store,{id:'a',jid:phone+'@s.whatsapp.net',phone,text:'halo',receivedAt:now});
 const base={customerId:customer,items:[],total:299000,currency:'IDR',status:'confirmed',createdAt:now,updatedAt:now,invoice:{code:'INV-ABC',payment:{methods:[],instructions:''},storeName:'Store'}};
 const put=async(id:string,notification:any,extra:any={})=>{const row={...base,id,...extra,notifications:{confirmed:{at:now-120000,...notification}}};await db.put(key('order',id),row);await db.put(key('invoice-list',id),id);return row};
 const eligible=await put('a',{state:'not_sent',reason:'offline'});
 await put('b',{state:'unknown'});await put('c',{state:'sending'});await put('d',{state:'not_sent',reason:'recipient_unavailable'});await put('e',{state:'not_sent',autoRetries:2});await put('f',{state:'not_sent',at:now-1000});await put('g',{state:'not_sent'},{status:'processing'});
 assert.equal(canAutoRetryOrder(eligible as any,now),true);
 let sent=0;const send=async(jid:string,text:string)=>{assert.equal(jid,phone+'@s.whatsapp.net');assert.match(text,/Pembayaran Terverifikasi/);sent++;return {state:'submitted' as const,messageId:'notice'}};
 assert.equal(await recoverOrderNotices(store,(id,s)=>notifyOrder(store,id,s,send,true),()=>true,now),1);assert.equal(sent,1);
 const row=await db.get<any>(key('order','a'));assert.equal(row.status,'confirmed');assert.equal(row.notifications.confirmed.state,'submitted');assert.equal(row.notifications.confirmed.autoRetries,1);
 assert.equal(await recoverOrderNotices(store,(id,s)=>notifyOrder(store,id,s,send,true),()=>true,now),0);assert.equal(sent,1);
});

test('P0: unavailable cart line remains visible and removable, valid promo line survives',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'cart-p0',jid:'12345678901234@lid',text:'',receivedAt:Date.now()};
 await captureIncoming(store,item);
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo'});
 const a=(await call(db,'products','POST',{name:'Produk Promo',price:500000,stock:2,discountType:'percent',discountValue:20})).data;
 const b=(await call(db,'products','POST',{name:'Produk Lama',price:100,stock:1})).data;
 const id='lid-12345678901234';
 await db.put('ec:cart:'+id,{customerId:id,items:[{productId:a.id,quantity:1},{productId:b.id,quantity:2}],updatedAt:Date.now()});
 const reply=(text:string)=>salesReply(store,{...item,text});
 const view=await reply('KERANJANG');
 assert.match(view??'',/Produk Promo/);assert.match(view??'',/Produk Lama.*Tidak tersedia/);
 assert.match(view??'',/400[. ]000/);
 assert.match(await reply('HAPUS KERANJANG 2')??'',/Keranjang diperbarui/);
 assert.match(await reply('KERANJANG')??'',/Produk Promo/);
 assert.equal((await db.get<any>('ec:cart:'+id)).items.length,1);
});

test('P0: recovery rotates past the first page and never retries uncertain orders',async()=>{
 const {key,recoverOrderNotices}=await import('../src/commerce.ts');
 const db=new MockStore(),store=asDB(db),now=Date.now();
 for(let i=0;i<32;i++){
  const id='scan-'+String(i).padStart(2,'0');
  await db.put(key('invoice-list',id),id);
  await db.put(key('order',id),{id,status:'confirmed',invoice:{},notifications:{confirmed:{state:i===31?'not_sent':'unknown',reason:'offline',at:now-120000}}});
 }
 const calls:string[]=[];const retry=async(id:string)=>{calls.push(id)};
 assert.equal(await recoverOrderNotices(store,retry,()=>true,now),0);
 assert.equal(await recoverOrderNotices(store,retry,()=>true,now),1);
 assert.deepEqual(calls,['scan-31']);
});

test('P0: natural shopping finds a product beyond the first page without Gemini',async()=>{
 const db=new MockStore(),store=asDB(db),item={id:'late-search',jid:'123@lid',text:'Ada Kamera Unik?',receivedAt:Date.now()};
 await call(db,'chatbot','PUT',{enabled:true,welcome:'Halo',aiEnabled:true});
 for(let i=0;i<105;i++){const id=String(i).padStart(3,'0');await store.put('ec:product:'+id,{id,name:i===104?'Kamera Unik':'Produk '+id,description:'',price:123000,stock:1,active:true,updatedAt:1})}
 const reply=await salesReply(store,item,{},[],undefined,async()=>{throw Error('Gemini must not be called')});
 assert.match(reply??'',/Kamera Unik/);assert.match(reply??'',/123[.]000/);
});

test('P0: opt-in invoice expiry preserves legacy and claimed invoices and restores stock once',async()=>{
 const {key,expireInvoice,validatePayment}=await import('../src/commerce.ts');const db=new MockStore(),store=asDB(db),now=Date.now();
 assert.equal(validatePayment({methods:[],instructions:'',expiryHours:24}).expiryHours,24);
 assert.throws(()=>validatePayment({methods:[],expiryHours:169}));
 await db.put(key('product','p'),{id:'p',stock:2});
 for(const [id,invoice] of [['legacy',{}],['claimed',{expiresAt:now-1,claimedAt:now-2}],['due',{expiresAt:now-1}]] as const)await db.put(key('order',id),{id,status:'pending',invoice,items:[{productId:'p',quantity:2}]});
 assert.equal(await expireInvoice(store,'legacy',now),false);assert.equal(await expireInvoice(store,'claimed',now),false);
 assert.equal(await expireInvoice(store,'due',now),true);assert.equal(await expireInvoice(store,'due',now),false);
 assert.equal((await db.get<any>(key('product','p'))).stock,4);assert.equal((await db.get<any>(key('order','due'))).invoice.expiredAt,now);
});

test('P0: late payment report on expired invoice is recorded without restoring order or stock',async()=>{
 const {key,claimInvoice,defaultHandoff}=await import('../src/commerce.ts');const db=new MockStore(),store=asDB(db),now=Date.now(),customer='lid-123',id='expired';
 await db.put('ec:handoff-settings',{...defaultHandoff,enabled:true,adminPhone:'6281234567890'});
 await db.put(key('order',id),{id,customerId:customer,status:'cancelled',total:100,items:[],invoice:{code:'INV-00000001',expiredAt:now-1000}});
 await db.put(key('invoice-code','INV-00000001'),id);
 assert.equal(await claimInvoice(store,'lid-456','INV-00000001'),undefined);
 const first=await claimInvoice(store,customer,'INV-00000001');assert.equal(first?.status,'cancelled');assert.ok(first?.invoice?.claimedAt);
 const second=await claimInvoice(store,customer,'INV-00000001');assert.equal(second?.invoice?.claimedAt,first?.invoice?.claimedAt);
 assert.equal((await db.get<any>(key('handoff',customer))).alerts.length,1);
});

test('empty recovery scans avoid redundant cursor writes',async()=>{
 const {recoverHandoffAlerts,recoverOrderNotices,expireInvoicePage,defaultHandoff}=await import('../src/commerce.ts');const db=new MockStore(),store=asDB(db);
 await db.put('ec:handoff-settings',{...defaultHandoff,enabled:true,adminPhone:'6281234567890'});
 assert.equal(await recoverHandoffAlerts(store,async()=>{throw Error('unexpected send')},()=>true),0);
 assert.equal(await recoverOrderNotices(store,async()=>{throw Error('unexpected send')},()=>true),0);
 assert.equal(await expireInvoicePage(store),0);
 for(const name of ['handoff','order','expiry'])assert.equal(await db.get('wa-recovery:'+name+'-cursor'),undefined);
});

test('identical normalized AI, payment, handoff and FAQ saves do not write again; changes still persist',async()=>{
 const db=new MockStore();
 const cases:[string,any,any][]=[
  ['chatbot',{enabled:true,welcome:'Halo',storeName:' Uji '},{enabled:true,welcome:'Halo baru',storeName:'Uji'}],
  ['payment',{methods:[],instructions:' Uji ',expiryHours:24},{methods:[],instructions:'Uji',expiryHours:48}],
  ['handoff-settings',{enabled:false,adminPhone:'',onFallback:true,onOrder:true,onPayment:true,pauseOnOrder:false,pauseOnPayment:true},{enabled:false,adminPhone:'',onFallback:false,onOrder:true,onPayment:true,pauseOnOrder:false,pauseOnPayment:true}],
  ['knowledge',{items:[{question:'Q',answer:' A '}]},{items:[{question:'Q',answer:'B'}]}]
 ];
 for(const [path,base,changed] of cases){
  const first=await call(db,path,'PUT',base);assert.equal(first.status,200,path);const count=db.writes;
  const repeat=await call(db,path,'PUT',base);assert.equal(repeat.status,200,path);assert.equal(db.writes,count,path);assert.deepEqual(repeat.data,first.data,path);
  const update=await call(db,path,'PUT',changed);assert.equal(update.status,200,path);assert.equal(db.writes,count+1,path);assert.notDeepEqual(update.data,first.data,path);
  assert.deepEqual((await call(db,path)).data,update.data,path);
 }
});

 test('business backup excludes AI consent and legacy memory; restore discards those rows and disables AI',async()=>{
 const db=new MockStore(),store=asDB(db);
 await store.put('ec:ai-consent:lid-test',{version:1,status:'granted',at:Date.now()});await store.put('ec:ai-memory:lid-test',{turns:['synthetic legacy']});
 await store.put('ec:bot',{enabled:true,aiEnabled:true,aiMemory:true,welcome:'Halo'});
 const result=await dataManagement(new Request('https://example.test/api/v1/data/backup'),store);const backup=await result.json() as any;
 assert.equal(result.status,200);assert.equal(backup.rows.some((r:any)=>/ec:ai-consent:|ec:ai-memory:/.test(r[0])),false);
 const legacy={format:'wa-sales-business',version:1,createdAt:Date.now(),rows:[...backup.rows,['ec:ai-consent:lid-test',{version:1,status:'granted',at:Date.now()}],['ec:ai-memory:lid-test',{turns:['synthetic legacy']}]]};
 const restore=await dataManagement(new Request('https://example.test/api/v1/data/restore',{method:'POST',body:JSON.stringify({confirm:'RESTORE DATA',backup:legacy})}),store);
 assert.equal(restore.status,200);assert.equal(await store.get('ec:ai-consent:lid-test'),undefined);assert.equal(await store.get('ec:ai-memory:lid-test'),undefined);
 const bot=await store.get<any>('ec:bot');assert.equal(bot.enabled,false);assert.equal(bot.aiEnabled,false);assert.equal(bot.aiMemory,false);
});
