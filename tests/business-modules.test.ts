import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commerceRequest,captureIncoming,key,type Product} from '../src/commerce.ts';
import {salesReply} from '../src/sales.ts';
import {getBusiness,changeBusiness,catalogKey,productPrice,ensureUnifiedCatalog} from '../src/business-modules.ts';
import {nextCatalogImage} from '../src/product-media.ts';
class Store{
 rows=new Map<string,unknown>();
 async get<T>(k:string):Promise<T|undefined>{return structuredClone(this.rows.get(k)) as T|undefined}
 async put(k:string,v:unknown){this.rows.set(k,structuredClone(v))}
 async delete(k:string){return this.rows.delete(k)}
 async list<T>(o:{prefix:string;end?:string;startAfter?:string;limit?:number}){return new Map([...this.rows].filter(([k])=>k.startsWith(o.prefix)&&(!o.end||k<o.end)&&(!o.startAfter||k>o.startAfter)).sort(([a],[b])=>a<b?-1:a>b?1:0).slice(0,o.limit??100).map(([k,v])=>[k,structuredClone(v) as T]))}
 async transaction<T>(fn:(tx:Store)=>Promise<T>){const snapshot=structuredClone(this.rows);try{return await fn(this)}catch(e){this.rows=snapshot;throw e}}
}
const dbOf=(s:Store)=>s as unknown as DurableObjectStorage;
async function call(s:Store,path:string,method='GET',body?:unknown,idem?:string){
 const r=await commerceRequest(new Request('https://test.invalid/api/v1/'+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(idem?{'Idempotency-Key':idem}:{})},...(body?{body:JSON.stringify(body)}:{})}),dbOf(s));
 return {status:r.status,data:await r.json() as any};
}
const customer='pn-6281234567890';
async function approveShipping(s:Store,chat:(text:string)=>Promise<string|undefined>,fee:number){
 assert.match(await chat('CHECKOUT')??'',/ALAMAT/);
 assert.equal((await call(s,'invoices')).data.items.length,0);
 assert.match(await chat('KONFIRMASI PESANAN')??'',/tidak berlaku|ongkir/i);
 assert.match(await chat('ALAMAT Budi | 081234567890 | Jalan Contoh nomor 10 | Kuta Alam | Banda Aceh | Aceh | 23111')??'',/Alamat diterima/);
 const list=await call(s,'shipping');assert.equal(list.status,200);assert.equal(list.data.items.length,1);
 const req=list.data.items[0];
 assert.match(await chat('CHECKOUT')??'',/Menunggu ongkir/);
 const offer=await call(s,'shipping/'+customer,'PUT',{requestId:req.id,updatedAt:req.updatedAt,courier:'JNE',fee});
 assert.equal(offer.status,200);assert.equal(offer.data.offer.fee,fee);
}

async function setup(){
 const s=new Store(),db=dbOf(s),item={id:'incoming',phone:'6281234567890',jid:'6281234567890@s.whatsapp.net',receivedAt:Date.now(),text:''};
 await captureIncoming(db,item);
 await call(s,'chatbot','PUT',{enabled:true,welcome:'Halo',fallback:'Hubungi admin',catalogImages:true,aiEnabled:true});
 const chat=(text:string,request?:typeof fetch)=>salesReply(db,{...item,text},{GEMINI_API_KEY:request?'synthetic':undefined},[],undefined,request);
 return {s,db,item,chat};
}
test('default digital preserves legacy data; module products, filters, price modes and cursors are isolated',async()=>{
 const {s,db}=await setup();
 assert.deepEqual(await getBusiness(db),{activeModule:'digital',revision:0});
 await s.put(key('product','legacy'),{id:'legacy',name:'Legacy',price:20000,stock:1,active:true,description:'',updatedAt:1});
 const property=(await call(s,'products','POST',{name:'Rumah',module:'property',priceMode:'from',price:3500000000,details:{location:'Aceh',certificate:'SHM'}})).data;
 assert.equal(productPrice(property),'Mulai Rp3.500.000.000');
 assert.equal((await call(s,'products','POST',{name:'Invalid',module:'property',details:{nik:'123'}})).status,400);
 assert.equal((await call(s,'products','POST',{name:'Invalid',module:'retail',priceMode:'ask',stock:2})).status,400);
 assert.equal((await call(s,'products/'+property.id,'PUT',{module:'dealer'})).status,409);
 assert.equal((await call(s,'products?module=bogus')).status,400);
 assert.equal((await call(s,'products')).data.items[0].name,'Legacy');
 assert.equal((await call(s,'products?module=property')).data.items[0].name,'Rumah');
 assert.equal((await call(s,'products?module=digital&cursor=ec:product:'+property.id)).status,400);
 await changeBusiness(db,'property');
 assert.equal((await call(s,'products')).data.items[0].name,'Rumah');
 assert.equal((await call(s,'products?module=digital')).data.items[0].name,'Legacy');
 assert.equal((await call(s,'business-module','PUT',{activeModule:'invalid'})).status,400);
 assert.equal((await call(s,'products','POST',{name:'Apartemen'})).data.module,'property');
 const first=(await call(s,'products?limit=1')).data;assert.equal(first.items.length,1);assert.ok(first.nextCursor);
 const second=(await call(s,'products?limit=1&cursor='+encodeURIComponent(first.nextCursor))).data;assert.equal(second.items.length,1);assert.notEqual(second.items[0].id,first.items[0].id);assert.equal(second.nextCursor,null);
});
test('switch cancels pending follow-ups and invalidates UI/FAQ revision without deleting prior data',async()=>{
 const {s,db,chat}=await setup();
 const digital=(await call(s,'products','POST',{name:'Ebook',price:50000,stock:2})).data;
 await call(s,'knowledge','PUT',{items:[{question:'Apa garansinya?',answer:'Digital FAQ'}],revision:0});
 await s.put('ec:fu-queue',[{id:'pending'}]);await s.put('ec:fu-settings',{enabled:true,revision:4});await s.put('ec:fu-consent:sample',{status:'granted'});
 const same=await changeBusiness(db,'digital');assert.equal(same.clearedFollowups,0);assert.equal(same.settings.revision,0);
 await chat('KATALOG');await chat('TAMBAH 1 1');
 await call(s,'payment','PUT',{methods:[{kind:'bank',provider:'Test Bank',number:'123456789',holder:'Test'}]});
 const quote=await chat('CHECKOUT');assert.match(quote??'',/KONFIRMASI PESANAN/);const code=(await s.get<{token:string}>(key('quote',customer)))?.token;assert.ok(code);
 const selection=await s.get<{token:string}>(key('selection',customer));assert.ok(selection);
 const change=await changeBusiness(db,'property');assert.equal(change.clearedFollowups,1);assert.equal(change.followupDisabled,true);assert.deepEqual(await s.get('ec:fu-queue'),[]);
 assert.equal((await s.get<any>('ec:fu-settings')).enabled,false);assert.deepEqual(await s.get('ec:fu-consent:sample'),{status:'granted'});
 assert.deepEqual((await call(s,'knowledge')).data.items,[]);
 assert.equal((await call(s,'knowledge','PUT',{items:[],revision:0})).status,409);
 assert.equal((await call(s,'knowledge','PUT',{items:[{question:'Apa garansinya?',answer:'Properti FAQ'}],revision:1})).status,200);
 assert.equal(await chat('Apa garansinya?'),'Properti FAQ');
 assert.match(await chat('waec:buy:'+selection.token+':1')??'',/KATALOG/);
 assert.equal((await call(s,'orders')).data.items.length,0);
 assert.equal((await call(s,'carts/'+customer,'PUT',{items:[{productId:digital.id,quantity:1}]})).status,409);
 await changeBusiness(db,'digital');assert.equal(await chat('Apa garansinya?'),'Digital FAQ');
 assert.match(await chat('KONFIRMASI '+code)??'',/tidak berlaku/);assert.equal((await call(s,'carts/'+customer)).data.items.length,1);
 assert.equal((await call(s,'orders')).data.items.length,0);
});
test('retail has separate inventory/cart, invoice stays payable after module change',async()=>{
 const {s,db,chat}=await setup();
 const d=(await call(s,'products','POST',{name:'Ebook',price:50000,stock:4})).data;
 await call(s,'carts/'+customer,'PUT',{items:[{productId:d.id,quantity:1}]});
 await changeBusiness(db,'retail');
 const p=(await call(s,'products','POST',{name:'Kaos',price:80000,stock:3,unlimitedStock:true,details:{sku:'K-01',variant:'XL'}})).data;
 assert.equal(p.unlimitedStock,false);
 assert.equal((await call(s,'carts/'+customer)).data.items.length,0);
 assert.equal((await call(s,'carts/'+customer,'PUT',{items:[{productId:d.id,quantity:1}]})).status,409);
 await call(s,'payment','PUT',{methods:[{kind:'bank',provider:'Test Bank',number:'123456789',holder:'Test'}]});
 assert.match(await chat('KATALOG')??'',/Kaos/);
 assert.match(await chat('BELI 1')??'',/keranjang/);await approveShipping(s,chat,0);assert.match(await chat('CHECKOUT')??'',/80.000/);assert.match(await chat('KONFIRMASI PESANAN')??'',/INVOICE/);
 const invoice=(await call(s,'invoices')).data.items[0];
 assert.equal(invoice.module,'retail');assert.equal(invoice.total,80000);
 assert.equal((await call(s,'products/'+p.id)).data.stock,2);
 await changeBusiness(db,'property');
 assert.match(await chat('INVOICE')??'',/INVOICE/);assert.match(await chat('SUDAH BAYAR')??'',/teruskan ke Admin/);
 assert.equal((await call(s,'orders','POST',{customerId:customer},'inquiry-reject')).status,409);
 await changeBusiness(db,'digital');assert.equal((await call(s,'carts/'+customer)).data.items[0].productId,d.id);
 assert.equal((await call(s,'products/'+d.id)).data.stock,4);
});
for(const [module,name,details] of [['property','Rumah uji',{location:'Aceh',certificate:'SHM'}],['dealer','Mobil uji',{brand:'Contoh',model:'Test',year:'2026'}],['finance','Pembiayaan uji',{provider:'Penyedia uji',tenor:'12 bulan'}],['services','Jasa uji',{serviceArea:'Aceh'}],['general','Penawaran uji',{specification:'Contoh'}]] as const){
 test(module+' consultation records inquiry and CRM/handoff, never charges customer',async()=>{
  const {s,db,item,chat}=await setup();await changeBusiness(db,module);
  const p=(await call(s,'products','POST',{name,details,priceMode:'ask'})).data;
  await call(s,'handoff-settings','PUT',{enabled:true,adminPhone:'6281111111111',onFallback:true,onOrder:true,onPayment:true,pauseOnOrder:false,pauseOnPayment:true});
  await s.put(key('product',p.id),{...p,hasImage:true});await s.put(key('image',p.id),{bytes:new Uint8Array([1]),thumbnail:new Uint8Array([2]),width:1,height:1});
  const photos:any[]=[];assert.match(await salesReply(db,{...item,text:'KATALOG'},{},photos)??'',/MINAT/);
  assert.equal(photos[0].inquiry,true);assert.ok(await nextCatalogImage(db,photos[0]));
  assert.match(await chat('DETAIL 1')??'',/MINAT 1/);
  let aiCalls=0;const mock=async()=>{aiCalls++;throw Error('unexpected')};
  if(module==='finance'){assert.match(await chat('Berapa tenornya?',mock as typeof fetch)??'',/Tenor|tenor/);assert.equal(aiCalls,0);}
  assert.match(await chat('CHECKOUT')??'',/tidak menggunakan/);
  const r=await chat('MINAT 1');assert.match(r??'',/Minat.*tercatat/);
  const rows=(await call(s,'inquiries')).data.items;assert.equal(rows.length,1);assert.equal(rows[0].productId,p.id);
  assert.equal((await call(s,'orders')).data.items.length,0);
  assert.equal((await call(s,'products/'+p.id)).data.stock,0);
  const h=await s.get<any>(key('handoff',customer));assert.equal(h.reason,'inquiry');assert.equal(h.paused,true);assert.equal(h.alerts[0].productName,name);
  assert.equal((await call(s,'crm/customers/'+customer)).data.crm.stage,'negotiation');
  await chat('BOT');await chat('KATALOG');await chat('BELI 1');assert.equal((await call(s,'inquiries')).data.items.length,1);
  assert.equal((await call(s,'inquiries/'+rows[0].id,'PUT',{status:'contacted'})).data.status,'contacted');
  assert.equal((await call(s,'inquiries/'+rows[0].id,'PUT',{status:'invalid'})).status,400);
  assert.equal((await call(s,'inquiries/'+rows[0].id,'PUT',{status:'closed'})).data.status,'closed');
  await changeBusiness(db,'digital');assert.equal(await nextCatalogImage(db,photos[0]),undefined);
  assert.deepEqual((await call(s,'inquiries')).data.items,[]);assert.equal((await call(s,'inquiries?module='+module)).data.items.length,1);
 });
}

test('unified catalog shows mixed products, migrates carts and checks out direct items only',async()=>{
 const {s,db,chat}=await setup();
 const d=(await call(s,'products','POST',{name:'Ebook Uji',module:'digital',price:50000,stock:0,unlimitedStock:true})).data;
 await call(s,'carts/'+customer,'PUT',{items:[{productId:d.id,quantity:1}]});
 await changeBusiness(db,'retail');
 const p=(await call(s,'products','POST',{name:'Kaos Uji',module:'retail',price:80000,stock:3})).data;
 await call(s,'carts/'+customer,'PUT',{items:[{productId:p.id,quantity:1}]});
 const food=(await call(s,'products','POST',{name:'Nasi Goreng',module:'restaurant',price:25000,stock:5})).data;
 const house=(await call(s,'products','POST',{name:'Rumah Uji',module:'property',priceMode:'ask'})).data;
 await changeBusiness(db,'retail',true);
 assert.equal((await call(s,'products')).data.items.length,4);
 const catalog=await chat('KATALOG TEKS');for(const name of ['Ebook Uji','Kaos Uji','Nasi Goreng','Rumah Uji'])assert.ok(catalog?.includes(name));
 const cart=(await call(s,'carts/'+customer)).data;assert.equal(cart.items.length,2);
 assert.equal(await s.get(catalogKey('cart',customer,'retail')),undefined);
 assert.equal((await call(s,'carts/'+customer,'PUT',{items:[{productId:house.id,quantity:1}]})).status,409);
 await call(s,'payment','PUT',{methods:[{kind:'bank',provider:'Test Bank',number:'123456789',holder:'Test'}]});
 await chat('CARI Nasi Goreng');assert.match(await chat('BELI 1')??'',/masuk keranjang/);
 await approveShipping(s,chat,10000);const summary=await chat('CHECKOUT');assert.match(summary??'',/155.000/);assert.match(summary??'',/165.000/);assert.match(await chat('KONFIRMASI PESANAN')??'',/INVOICE/);
 const invoice=(await call(s,'invoices')).data.items[0];assert.equal(invoice.total,165000);assert.equal(invoice.shipping.fee,10000);
 assert.equal((await call(s,'products/'+food.id)).data.stock,4);
 assert.equal((await call(s,'products/'+p.id)).data.stock,2);
 assert.equal((await call(s,'products/'+d.id)).data.stock,0);
 assert.equal((await call(s,'carts/'+customer)).data.items.length,0);
});
test('unified consultation uses selected product type and creates no invoice',async()=>{
 const {s,db,chat}=await setup();
 const p=(await call(s,'products','POST',{name:'Konsultasi Klinik',module:'clinic',priceMode:'ask'})).data;
 await changeBusiness(db,'digital',true);
 await call(s,'handoff-settings','PUT',{enabled:true,adminPhone:'6281111111111',onFallback:true,onOrder:true,onPayment:true,pauseOnOrder:false,pauseOnPayment:true});
 assert.match(await chat('KATALOG')??'',/Konsultasi Klinik/);
 assert.match(await chat('BELI 1')??'',/Minat.*tercatat/);
 const rows=(await call(s,'inquiries?module=clinic')).data.items;
 assert.equal(rows.length,1);assert.equal(rows[0].productId,p.id);
 assert.equal((await call(s,'invoices')).data.items.length,0);
});


test('promotion labels show discount savings and optional WIB period',()=>{
 const p={id:'promo',name:'Promo',description:'',price:500000,stock:1,active:true,updatedAt:0,discountType:'percent' as const,discountValue:20};
 assert.match(productPrice(p),/~Rp500\.000~.*Rp400\.000.*Diskon 20%.*Hemat Rp100\.000/);
 assert.doesNotMatch(productPrice(p),/WIB/);
 assert.match(productPrice({...p,promoEnd:Date.now()+86400000}),/Promo hingga .*WIB/);
 assert.equal(productPrice({...p,promoEnd:Date.now()-1}),'Rp500.000');
});
