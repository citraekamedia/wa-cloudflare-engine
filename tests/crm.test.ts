import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commerceRequest,captureIncoming,defaultBot,type Incoming,type NoticeSender} from '../src/commerce.ts';
import {defaultCrmSettings,promoteCrm,recordCrmOutgoing} from '../src/crm.ts';
import {salesReply} from '../src/sales.ts';
class MockStore{
 rows=new Map<string,unknown>();writes=0;
 async get<T>(key:string){return structuredClone(this.rows.get(key)) as T|undefined}
 async put(key:string,value:unknown){this.writes++;this.rows.set(key,structuredClone(value))}
 async delete(key:string){return this.rows.delete(key)}
 async list<T>(opt:{prefix:string;limit?:number;startAfter?:string}){return new Map([...this.rows].filter(([k])=>k.startsWith(opt.prefix)&&(!opt.startAfter||k>opt.startAfter)).sort(([a],[b])=>a<b?-1:a>b?1:0).slice(0,opt.limit??100).map(([k,v])=>[k,structuredClone(v) as T]))}
 async transaction<T>(fn:(tx:MockStore)=>Promise<T>){const snapshot=structuredClone(this.rows);try{return await fn(this)}catch(e){this.rows=snapshot;throw e}}
 get db(){return this as unknown as DurableObjectStorage}
 async call(path:string,method='GET',body?:unknown,send?:NoticeSender){const r=await commerceRequest(new Request('https://local.test/api/v1/'+path,{method,headers:{'Content-Type':'application/json','Idempotency-Key':'crm-test-1'},...(body?{body:JSON.stringify(body)}:{})}),this.db,send);return {status:r.status,data:await r.json() as any}}
 async crm(path:string,method='GET',body?:unknown){return this.call('crm/'+path,method,body)}
 async profile(id=customerId){return (await this.crm('customers/'+id)).data}
}
const phone='6281234567890',customerId='pn-'+phone,other='6289876543210',otherId='pn-'+other;
const msg=(text:string,id='a',p=phone,at=Date.now(),lid?:string):Incoming=>({id,text,jid:lid??p+'@s.whatsapp.net',phone:p,receivedAt:at,...(lid?{lid}:{})});
const setup=async()=>{const s=new MockStore();await s.put('ec:bot',{...defaultBot,enabled:true,welcome:'Halo {nama}',fallback:'Bantuan'});await captureIncoming(s.db,msg('awal'));return s};
const chat=(s:MockStore,text:string,p=phone)=>salesReply(s.db,msg(text,'chat',p));
test('CRM settings defaults, validation and idempotent writes',async()=>{
 const s=new MockStore();assert.deepEqual((await s.crm('settings')).data,defaultCrmSettings);
 const n=s.writes;assert.equal((await s.crm('settings','PUT',defaultCrmSettings)).status,200);assert.equal(s.writes,n);
 assert.equal((await s.crm('settings','PUT',{...defaultCrmSettings,askName:'yes'})).status,400);
 assert.equal((await s.crm('settings','PUT',{...defaultCrmSettings,namePrompt:'\n'})).status,400);
 const cfg={...defaultCrmSettings,askName:true,saveOutgoing:true};assert.deepEqual((await s.crm('settings','PUT',cfg)).data,cfg);assert.deepEqual((await s.crm('settings')).data,cfg);
});
test('manual CRM contact, tags, notes, pipeline, duplicate and invalid identities',async()=>{
 const s=new MockStore();const p=await s.crm('customers','POST',{phone:'+'+phone,name:'Budi',tags:['VIP','vip','Lead IG'],notes:'Prospek kampanye',stage:'interested'});
 assert.equal(p.status,201);assert.equal(p.data.id,customerId);assert.deepEqual(p.data.crm.tags,['VIP','Lead IG']);assert.equal(p.data.jid,undefined);
 assert.equal((await s.crm('customers','POST',{phone,name:'X'})).status,409);
 assert.equal((await s.crm('customers','POST',{phone:'0123'})).status,400);
 assert.equal((await s.crm('customers/'+customerId,'PUT',{stage:'invalid'})).status,400);
 assert.equal((await s.crm('customers/'+customerId,'PUT',{tags:Array(13).fill('tag')})).status,400);
 assert.equal((await s.crm('customers/'+customerId,'PUT',{tags:['a,b']})).status,400);
 assert.equal((await s.crm('customers/bogus')).status,400);
 assert.equal((await s.crm('customers/pn-'+other)).status,404);
 const saved=(await s.crm('customers/'+customerId,'PUT',{name:'Budi Baru',phone:other,jid:other+'@s.whatsapp.net',stageLocked:true})).data;
 assert.equal(saved.phone,phone);assert.equal(saved.jid,undefined);assert.equal(saved.name,'Budi Baru');assert.equal(saved.crm.stageLocked,true);
 const result=await s.crm('customers?q=budi&stage=interested&tag=vip');assert.equal(result.data.items.length,1);
 assert.equal((await s.crm('customers?stage=customer')).data.items.length,0);
 assert.equal((await s.crm('customers?cursor=ec:order:fake')).status,400);
});
test('existing contact upgraded lazily, fresh activity preserves CRM metadata and throttling',async()=>{
 const s=new MockStore();await s.put('ec:customer:'+customerId,{id:customerId,name:'Lama',phone,jid:phone+'@s.whatsapp.net',updatedAt:1000});
 assert.equal((await s.profile()).firstSeenAt,null);assert.equal((await s.profile()).crm.stage,'prospect');
 await s.crm('customers/'+customerId,'PUT',{stage:'negotiation',tags:['VIP'],notes:'Hubungi nanti',stageLocked:true});
 const stats:any[]=[];await captureIncoming(s.db,msg('hi','x1',phone,2000),v=>stats.push(v));
 assert.equal(stats[0].customerWriteAvoided,true);await captureIncoming(s.db,msg('hi','x2',phone,65000),v=>stats.push(v));assert.equal(stats[1].customerWriteAvoided,false);
 const c=await s.profile();assert.equal(c.name,'Lama');assert.equal(c.crm.notes,'Hubungi nanti');assert.equal(c.crm.stage,'negotiation');assert.deepEqual(c.crm.tags,['VIP']);assert.equal(c.updatedAt,65000);assert.equal(c.firstSeenAt,null);
 await captureIncoming(s.db,msg('alias','x3',phone,66000,'1234567890123@lid'));assert.equal((await s.profile()).lid,'1234567890123@lid');
});
test('onboarding honors opt-out, retries unanswered greeting and stops after name or skip',async()=>{
 const s=await setup();await s.crm('settings','PUT',{...defaultCrmSettings,askName:false});assert.match(await chat(s,'Halo')??'',/^Halo Kak/);assert.equal((await s.profile()).crm.nameState,undefined);
 await s.crm('settings','PUT',{...defaultCrmSettings,askName:true});
 assert.match(await chat(s,'Assalamualaikum')??'',/NAMA Budi[\s\S]*LEWATI/);assert.equal((await s.profile()).crm.nameState,'requested');
 const writes=s.writes;assert.match(await chat(s,'Halo')??'',/NAMA Budi/);assert.equal(s.writes,writes);
 await s.call('products','POST',{name:'Produk Uji',price:1000,stock:10});
 assert.match(await chat(s,'KATALOG')??'',/Produk Uji/);assert.equal((await s.profile()).name,'');
 await chat(s,'nama produk ini');assert.equal((await s.profile()).name,'');await chat(s,'BOT');
 assert.match(await chat(s,'NAMA 123')??'',/format berikut:/);
 assert.match(await chat(s,'Nama saya Budi Santoso')??'',/Halo Kak Budi Santoso!/);
 assert.equal((await s.profile()).name,'Budi Santoso');assert.match(await chat(s,'Halo')??'',/^Halo Kak Budi Santoso/);
 await captureIncoming(s.db,msg('halo','other',other));assert.match(await chat(s,'Halo',other)??'',/NAMA Budi/);
 assert.match(await chat(s,'LEWATI',other)??'',/tanpa meminta nama/);assert.doesNotMatch(await chat(s,'halo',other)??'',/NAMA Budi/);assert.equal((await s.profile(otherId)).crm.nameState,'skipped');assert.equal((await s.profile()).name,'Budi Santoso');
});
test('name command does not call Gemini or interrupt human takeover',async()=>{
 const s=await setup();await s.crm('settings','PUT',{...defaultCrmSettings,askName:true});await s.put('ec:bot',{...defaultBot,enabled:true,aiEnabled:true,welcome:'Hai {nama}'});
 let calls=0;const fake=async()=>{calls++;throw Error('unexpected')};
 assert.match(await salesReply(s.db,msg('NAMA Siti'),{GEMINI_API_KEY:'synthetic'},[],undefined,fake as typeof fetch)??'',/Siti/);assert.equal(calls,0);
 await s.put('ec:handoff:'+customerId,{status:'handling',paused:true});
 assert.equal(await chat(s,'NAMA Rina'),undefined);assert.equal((await s.profile()).name,'Siti');
});
test('deterministic pipeline progresses on interest/cart/invoice/verified payment, never on claim alone',async()=>{
 const s=await setup();await s.call('products','POST',{name:'Uji',price:25000,stock:5});
 await s.call('payment','PUT',{methods:[{kind:'bank',provider:'Bank Test',number:'1234567890',holder:'Toko Test'}],instructions:'Konfirmasi'});
 assert.equal((await s.profile()).crm.stage,'prospect');
 await chat(s,'KATALOG');assert.equal((await s.profile()).crm.stage,'interested');
 await chat(s,'TAMBAH 1 1');assert.equal((await s.profile()).crm.stage,'negotiation');
 assert.match(await chat(s,'CHECKOUT')??'',/KONFIRMASI PESANAN/);assert.equal((await s.profile()).crm.stage,'negotiation');const reply=await chat(s,'KONFIRMASI PESANAN');assert.match(reply??'',/INV-/);assert.equal((await s.profile()).crm.stage,'closing');
 const invoice=(await s.call('invoices')).data.items[0];assert.ok(invoice);
 await chat(s,'SUDAH BAYAR');assert.equal((await s.profile()).crm.stage,'closing');
 const r=await s.call('orders/'+invoice.id+'/status','PUT',{status:'confirmed'});assert.equal(r.status,200);assert.equal((await s.profile()).crm.stage,'customer');
 const writes=s.writes;assert.equal(await promoteCrm(s.db,customerId,'interested'),false);assert.equal(s.writes,writes);
});
test('manual stage lock and global auto-stage disable are respected',async()=>{
 const s=await setup();await s.crm('customers/'+customerId,'PUT',{stage:'prospect',stageLocked:true});assert.equal(await promoteCrm(s.db,customerId,'closing'),false);
 await s.crm('customers/'+customerId,'PUT',{stageLocked:false});await s.crm('settings','PUT',{...defaultCrmSettings,autoStage:false});assert.equal(await promoteCrm(s.db,customerId,'customer'),false);
 assert.equal((await s.profile()).crm.stage,'prospect');await s.crm('customers/'+customerId,'PUT',{stage:'customer'});assert.equal((await s.profile()).crm.stage,'customer');
});
test('history reads existing incoming keys for known identities and isolates unrelated customers',async()=>{
 const s=await setup();const lid='1234567890123@lid';await captureIncoming(s.db,msg('alias','a2',phone,Date.now(),lid));
 await captureIncoming(s.db,msg('private other','b1',other));
 await s.put('msg:'+encodeURIComponent(lid)+':legacy',{id:'legacy',jid:lid,text:'legacy alias',receivedAt:1});
 await s.put('msg:'+encodeURIComponent(lid)+':unrelated',{id:'unrelated',jid:lid,phone:other,text:'unrelated',receivedAt:2});
 const r=await s.crm('history/'+customerId+'?direction=in');assert.equal(r.status,200);assert.deepEqual(r.data.items.map((m:any)=>m.text).sort(),['alias','awal','legacy alias']);
 assert.deepEqual((await s.crm('history/'+otherId)).data.items.map((m:any)=>m.text),['private other']);
 assert.equal((await s.crm('history/'+customerId+'?cursor=ec:order:x')).status,400);
 assert.equal((await s.crm('history/'+customerId+'?direction=all')).status,400);
});
test('outgoing recording opt-in, no duplicate or unrelated sends, order and admin outcomes distinguished',async()=>{
 const s=await setup();await captureIncoming(s.db,msg('other','b1',other));
 assert.equal(await recordCrmOutgoing(s.db,customerId,'bot','off','submitted'),false);
 await s.crm('settings','PUT',{...defaultCrmSettings,saveOutgoing:true});
 assert.equal(await recordCrmOutgoing(s.db,customerId,'bot','Katalog','submitted','media'),true);
 await recordCrmOutgoing(s.db,customerId,'admin','Halo','unknown');await recordCrmOutgoing(s.db,otherId,'bot','Other','submitted');
 const r=await s.crm('history/'+customerId+'?direction=out');assert.equal(r.data.items.length,2);assert.deepEqual(r.data.items.map((v:any)=>v.state).sort(),['submitted','unknown']);assert.equal(r.data.items.find((v:any)=>v.actor==='bot').format,'media');
 assert.equal((await s.crm('history/'+otherId+'?direction=out')).data.items.length,1);
});
test('bounded contact pagination advances across empty filtered pages without skipping match',async()=>{
 const s=new MockStore();for(let n=100;n<=205;n++){const id='pn-62812345'+n;await s.put('ec:customer:'+id,{id,phone:id.slice(3),name:n===205?'Target':'Lain',updatedAt:n})}
 const first=(await s.crm('customers?q=target')).data;assert.equal(first.scanned,100);assert.equal(first.items.length,0);assert.ok(first.nextCursor);
 const second=(await s.crm('customers?q=target&cursor='+encodeURIComponent(first.nextCursor))).data;assert.equal(second.items.length,1);assert.equal(second.items[0].name,'Target');assert.equal(second.nextCursor,null);
});
test('transaction history reads existing order records, respects cursor and customer isolation',async()=>{
 const s=await setup();const base={items:[{name:'Test',quantity:1,unitPrice:1000,subtotal:1000,productId:'p'}],total:1000,createdAt:100,status:'pending',currency:'IDR'};
 for(let n=0;n<101;n++){const id=String(n).padStart(3,'0');await s.put('ec:order:'+id,{...base,id,customerId:otherId})}
 await s.put('ec:order:999',{...base,id:'999',customerId,invoice:{code:'INV-TEST'}});
 const first=(await s.crm('orders/'+customerId)).data;assert.equal(first.items.length,0);assert.equal(first.scanned,100);assert.ok(first.nextCursor);
 const page=(await s.crm('orders/'+customerId+'?cursor='+encodeURIComponent(first.nextCursor))).data;assert.equal(page.items.length,1);assert.equal(page.items[0].code,'INV-TEST');assert.equal(page.items[0].total,1000);assert.equal(page.nextCursor,null);
});
test('incoming history paginates across known aliases with no omissions',async()=>{
 const s=await setup();const lid='1234567890123@lid';await captureIncoming(s.db,msg('alias','a2',phone,Date.now(),lid));
 for(let i=0;i<5;i++)await s.put('msg:'+encodeURIComponent(lid)+':legacy'+i,{id:'legacy'+i,jid:lid,text:'legacy '+i,receivedAt:i+1});
 const seen=new Set<string>();let cursor:null|string=null;
 for(let n=0;n<10;n++){const r=await s.crm('history/'+customerId+'?limit=2'+(cursor?'&cursor='+encodeURIComponent(cursor):''));assert.equal(r.status,200);for(const item of r.data.items){assert.ok(!seen.has(item.id));seen.add(item.id)}cursor=r.data.nextCursor;if(!cursor)break}
 assert.equal(seen.size,7);assert.equal(cursor,null);
});
test('real order-notice and admin-reply routes record only attempted customer sends',async()=>{
 const s=await setup();await s.crm('settings','PUT',{...defaultCrmSettings,saveOutgoing:true});
 await s.call('products','POST',{name:'Uji',price:25000,stock:5});
 await s.call('payment','PUT',{methods:[{kind:'bank',provider:'Bank Test',number:'1234567890',holder:'Toko Test'}],instructions:'Konfirmasi'});
 await chat(s,'KATALOG');await chat(s,'TAMBAH 1 1');await chat(s,'CHECKOUT');await chat(s,'KONFIRMASI PESANAN');
 const invoice=(await s.call('invoices')).data.items[0];assert.ok(invoice);
 const submit:NoticeSender=async(jid,text)=>{assert.equal(jid,phone+'@s.whatsapp.net');assert.ok(text);return {state:'submitted',messageId:'test-submit'}};
 const r=await s.call('orders/'+invoice.id+'/status','PUT',{status:'confirmed'},submit);assert.equal(r.status,200);
 const again=await s.call('orders/'+invoice.id+'/status','PUT',{status:'confirmed'},submit);assert.equal(again.status,200);
 await s.put('ec:handoff:'+customerId,{status:'handling',paused:true});
 await s.call('handoffs/'+customerId+'/reply','POST',{text:'Sudah kami cek'},submit);
 await s.call('handoffs/'+customerId+'/reply','POST',{text:'Offline'},async()=>({state:'not_sent',reason:'offline'}));
 const history=(await s.crm('history/'+customerId+'?direction=out')).data.items;
 assert.equal(history.length,2);assert.deepEqual(history.map((v:any)=>v.actor).sort(),['admin','order']);assert.ok(history.some((v:any)=>v.text==='Sudah kami cek'));assert.equal(history.some((v:any)=>v.text==='Offline'),false);
});

test('reset and remove CRM contact preserve operational identity, commerce and history',async()=>{
 const s=await setup(),key='ec:customer:'+customerId;
 await s.crm('customers/'+customerId,'PUT',{name:'Budi',stage:'customer',tags:['VIP'],notes:'Catatan',stageLocked:true});
 const original=await s.get<any>(key);const protectedRows=['ec:order:order-test','ec:handoff:'+customerId,'ec:followup:consent:'+customerId,'ec:cart:'+customerId,'ec:crm-out:'+customerId+':test','unrelated'];
 for(const k of protectedRows)await s.put(k,{sentinel:k});
 await captureIncoming(s.db,msg('other','other-contact',other));
 assert.equal((await s.crm('reset-contact/'+customerId,'POST',{})).status,400);
 assert.equal((await s.crm('reset-contact/'+customerId,'POST',{confirm:'RESET_CRM_CONTACT'})).status,200);
 const reset=await s.profile();assert.equal(reset.name,'');assert.equal(reset.crm.stage,'prospect');assert.deepEqual(reset.crm.tags,[]);assert.equal(reset.crm.notes,'');assert.equal(reset.crm.stageLocked,false);assert.equal(reset.crm.nameState,undefined);assert.equal(reset.jid,original.jid);assert.equal(reset.firstSeenAt,original.firstSeenAt);
 await s.crm('customers/'+customerId,'PUT',{name:'Budi',tags:['VIP']});
 assert.equal((await s.crm('customers/'+customerId,'DELETE',{})).status,400);
 const removed=await s.crm('customers/'+customerId,'DELETE',{confirm:'DELETE_CRM_CONTACT'});assert.equal(removed.status,200);assert.equal(removed.data.removedFromCrm,true);
 assert.equal((await s.crm('customers/'+customerId)).status,404);assert.equal((await s.crm('customers/'+customerId,'PUT',{name:'X'})).status,404);assert.equal((await s.crm('customers')).data.items.length,1);
 const archived=await s.get<any>(key);assert.equal(archived.crmHidden,true);assert.equal(archived.name,'');assert.equal(archived.jid,original.jid);
 for(const k of protectedRows)assert.deepEqual(await s.get(k),{sentinel:k});
 assert.ok([...s.rows.keys()].some(k=>k.startsWith('msg:')));
 await captureIncoming(s.db,msg('awal'));assert.equal((await s.crm('customers/'+customerId)).status,404);
 await captureIncoming(s.db,msg('baru','new-after-delete'));assert.equal((await s.crm('customers/'+customerId)).status,200);assert.equal((await s.profile()).name,'');assert.equal((await s.profile()).crmHidden,undefined);
 await s.crm('customers/'+customerId,'DELETE',{confirm:'DELETE_CRM_CONTACT'});
 const added=await s.crm('customers','POST',{phone,name:'Nama baru'});assert.equal(added.status,201);assert.equal(added.data.name,'Nama baru');assert.equal(added.data.jid,original.jid);
});

test('name onboarding uses separated WhatsApp paragraphs and personalized Kak salutation',async()=>{
 const s=await setup();await s.crm('settings','PUT',{...defaultCrmSettings,askName:true});await s.put('ec:bot',{...defaultBot,enabled:true,aiEnabled:true,welcome:'Halo {nama}',fallback:'Bantuan'});
 const welcome=await chat(s,'Halo');
 assert.equal(welcome,'Halo Kak\n\n'+defaultCrmSettings.namePrompt+'\n\nBalas nama Kakak, contoh:\n*Budi* atau *NAMA Budi*\n\nAtau ketik *LEWATI*.');
 assert.equal(await chat(s,'NAMA Eko'),'Halo Kak Eko! Ada yang bisa saya bantu?');
 assert.equal((await s.profile()).name,'Eko');
 assert.equal(await chat(s,'NAMA Kak Eko'),'Halo Kak Eko! Ada yang bisa saya bantu?');
});

test('initial greeting asks by default, including a restored or reset contact',async()=>{
 const s=await setup();
 assert.equal(defaultCrmSettings.askName,true);
 assert.match(await chat(s,'Halo')??'',/Balas nama Kakak, contoh:\n\*Budi\* atau \*NAMA Budi\*/);
 const writes=s.writes;assert.match(await chat(s,'Halo')??'',/NAMA Budi/);assert.equal(s.writes,writes);
 await chat(s,'NAMA Eko');assert.doesNotMatch(await chat(s,'Halo')??'',/NAMA Budi/);
 await s.crm('reset-contact/'+customerId,'POST',{confirm:'RESET_CRM_CONTACT'});
 assert.match(await chat(s,'Halo')??'',/NAMA Budi/);
 await chat(s,'LEWATI');assert.doesNotMatch(await chat(s,'Halo')??'',/NAMA Budi/);
 await captureIncoming(s.db,msg('menu','first-menu',other));assert.match(await chat(s,'MENU',other)??'',/NAMA Budi/);
});

test('pending name accepts a plain name and returns concise configured greeting without Gemini',async()=>{
 const s=await setup();await s.put('ec:bot',{...defaultBot,enabled:true,aiEnabled:true,assistantName:'Gemi Assistant AI',welcome:'Halo! Perkenalkan saya Gemi Assistant AI. Ada yang bisa dibantu?'});
 let requests=0;const fake=async()=>{requests++;throw Error('unexpected')};
 await salesReply(s.db,msg('Halo'),{GEMINI_API_KEY:'test'},[],undefined,fake as typeof fetch);
 const reply=await salesReply(s.db,msg('Eko'),{GEMINI_API_KEY:'test'},[],undefined,fake as typeof fetch);
 assert.equal(reply,'Halo Kak Eko! Ada yang bisa Gemi bantu?');assert.equal((await s.profile()).name,'Eko');assert.equal(requests,0);
 assert.equal(await chat(s,'Halo'),'Halo Kak Eko! Ada yang bisa Gemi bantu?');
 await s.crm('reset-contact/'+customerId,'POST',{confirm:'RESET_CRM_CONTACT'});await chat(s,'Halo');await chat(s,'Katalog');assert.equal((await s.profile()).name,'');
 assert.equal(await chat(s,'NAMA Eko'),'Halo Kak Eko! Ada yang bisa Gemi bantu?');
 await s.put('ec:bot',{...defaultBot,enabled:true,aiEnabled:true,welcome:'Halo! Perkenalkan saya Gemi Assistant AI. Ada yang bisa dibantu?'});
 assert.equal(await chat(s,'Halo'),'Halo Kak Eko! Ada yang bisa Gemi bantu?');
});

test('welcome catalog quick reply is configurable and maps to catalog command',async()=>{
 const {incomingText}=await import('../src/incoming-text.ts');
 const s=await setup();let buttons:{id:string;text:string}[]=[];
 const greet=()=>salesReply(s.db,msg('Halo'),{},[],undefined,fetch,undefined,value=>{buttons=value});
 assert.match(await greet()??'',/KATALOG/);assert.deepEqual(buttons,[{id:'waec:catalog',text:'Katalog Produk'}]);
 assert.equal(incomingText({interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({id:'waec:catalog'})}}}),'KATALOG');
 assert.equal(incomingText({buttonsResponseMessage:{selectedButtonId:'waec:catalog'}}),'KATALOG');
 assert.equal((await s.call('chatbot','PUT',{...defaultBot,enabled:true,welcomeCatalogButton:true,welcomeCatalogLabel:'Lihat Produk'})).status,200);
 await greet();assert.equal(buttons[0].text,'Lihat Produk');
 assert.equal((await s.call('chatbot','PUT',{...defaultBot,enabled:true,welcomeCatalogButton:false})).status,200);
 buttons=[];await greet();assert.deepEqual(buttons,[]);
});
