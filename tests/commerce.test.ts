import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commerceRequest,captureIncoming,chatbotReply,validateItems,nextOrderStatus} from '../src/commerce.ts';
import {emitWebhook} from '../src/webhook.ts';
// A transaction mock restores data on failure; actual DO runtime tested separately.
class MockStore{
 rows=new Map<string,unknown>();
 async get<T>(key:string):Promise<T|undefined>{return structuredClone(this.rows.get(key)) as T|undefined}
 async put(key:string,value:unknown){this.rows.set(key,structuredClone(value))}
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
 const mock=async(_url:any,opts:any)=>{called++;assert.equal(opts.redirect,'error');assert.match(opts.headers['X-WA-Signature'],/^sha256=[0-9a-f]{64}$/);assert.equal(JSON.parse(opts.body).id,'e1');return new Response(null,{status:204})};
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
 const quote=await chat('CHECKOUT');assert.match(quote??'',/40.000/);
 const token=/KONFIRMASI ([a-f0-9]{8})/.exec(quote??'')?.[1];assert.ok(token);
 assert.match((await chat('KONFIRMASI 00000000'))??'',/tidak berlaku/);
 assert.equal((await call(db,'orders')).data.items.length,0);
 const result=await chat('KONFIRMASI '+token);assert.match(result??'',/Pesanan tercatat/);
 assert.equal(await chat('KONFIRMASI '+token),result);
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
 const q=await chat('CHECKOUT'),code=/KONFIRMASI ([a-f0-9]{8})/.exec(q??'')?.[1];assert.ok(code);
 await call(db,'products/'+p.id,'PUT',{price:15000});
 assert.match((await chat('KONFIRMASI '+code))??'',/tidak berlaku/);
 assert.equal((await call(db,'products/'+p.id)).data.stock,5);assert.equal((await call(db,'orders')).data.items.length,0);
});
test('FAQ storage and exact knowledge retrieval, Gemini cannot create transaction intent',async()=>{
 const db=new MockStore();
 const out=await call(db,'knowledge','PUT',{items:[{question:'Jam buka toko',answer:'09.00–17.00'}]});assert.equal(out.status,200);
 assert.equal(findFaq(out.data.items,'jam buka toko')?.answer,'09.00–17.00');
 assert.equal(findFaq(out.data.items,'pembayaran'),undefined);
 const fake=async()=>Response.json({candidates:[{content:{parts:[{text:'{"kind":"checkout","query":"now"}'}]}}]});
 assert.equal(await classifyIntent('pesan kopi',{GEMINI_API_KEY:'test',GEMINI_MODEL:'gemini-test'},fake as typeof fetch),undefined);
 const accepted=async()=>Response.json({candidates:[{content:{parts:[{text:'{"kind":"search","query":"kopi"}'}]}}]});
 assert.deepEqual(await classifyIntent('ingin kopi',{GEMINI_API_KEY:'test',GEMINI_MODEL:'gemini-test'},accepted as typeof fetch),{kind:'search',query:'kopi'});
 assert.equal(await classifyIntent('OTP 123456',{GEMINI_API_KEY:'test',GEMINI_MODEL:'gemini-test'},accepted as typeof fetch),undefined);
});
