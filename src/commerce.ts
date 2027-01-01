import {requiresShipping,acceptedShipping,shippingTotal,shippingBasis,offerShipping,availableFulfillment,type ProductFulfillment,type FulfillmentMethod,type ShippingRequest, type ShippingBasis} from './shipping.ts';
import {effectivePrice,type DiscountType} from './pricing.ts';
import {MODULES,isModule,productModule,isDirectModule,checkoutEnabled,cartModule,purchasable,visibleProduct,visibleProductPage,productIdFor,productPage,productPrice,moduleDetails,validateModuleDetails,getBusiness,changeBusiness,catalogKey,faqKey,correctRevision,type ModuleId,type BusinessSettings,type PriceMode} from './business-modules.ts';
import {followupRequest,followupOrderChanged,captureFollowupInbound} from './followup.ts';
// Single-store ecommerce API. Data lives under ec: in the existing SQLite-backed DO.
// All checkout/stock changes use an atomic storage transaction.
import {validPhone} from './policy.ts';
import {normalizeLid,pnFromJid} from './stability.ts';
export const PREFIX='/api/v1';
export type DB=DurableObjectStorage;
// Compare durable values inside the write transaction. Only identical, validated
// settings are skipped; unknown or changed records must still be persisted.
async function writeSettingsIfChanged(tx:DurableObjectTransaction,key:string,next:unknown,previous:unknown){if(JSON.stringify(previous)!==JSON.stringify(next))await tx.put(key,next)}
async function saveSettings(db:DB,key:string,next:unknown){await db.transaction(async tx=>writeSettingsIfChanged(tx,key,next,await tx.get(key)))}
export type Product={fulfillment?:ProductFulfillment;discountType?:DiscountType;discountValue?:number;promoStart?:number;promoEnd?:number;module?:ModuleId;details?:Record<string,string>;priceMode?:PriceMode;id:string;name:string;description:string;category?:string;hasImage?:boolean;digitalType?:string;license?:string;platform?:string;delivery?:string;demoUrl?:string;landingPageUrl?:string;checkoutUrl?:string;unlimitedStock?:boolean;price:number;stock:number;active:boolean;updatedAt:number};
import {crmRequest,promoteCrmInTransaction,recordCrmOutgoing,type Customer} from './crm.ts';
export type CartLine={productId:string;quantity:number};
export type Cart={customerId:string;items:CartLine[];updatedAt:number};
export type OrderLine=CartLine & {name:string;unitPrice:number;subtotal:number;stockReserved?:false};
export type OrderStatus='pending'|'confirmed'|'processing'|'fulfilled'|'cancelled';
type NotifyStatus='confirmed'|'processing'|'fulfilled';
export type OrderNotice={state:'not_sent'|'sending'|'submitted'|'unknown'|'manual_confirmed';at:number;reason?:'offline'|'recipient_unavailable';messageId?:string;autoRetries?:number};
export type NoticeSender=(jid:string,text:string)=>Promise<{state:'not_sent';reason:'offline'|'recipient_unavailable'}|{state:'submitted';messageId:string}|{state:'unknown'}>;
const isNoticeStatus=(s:unknown):s is NotifyStatus=>s==='confirmed'||s==='processing'||s==='fulfilled';
export const orderStatusLabel=(status:OrderStatus)=>({pending:'Menunggu verifikasi pembayaran',confirmed:'Pembayaran terverifikasi',processing:'Pesanan sedang diproses',fulfilled:'Pesanan selesai',cancelled:'Invoice dibatalkan'}[status]);
export type PaymentMethod={kind:'bank'|'wallet';provider:string;number:string;holder:string};
export type PaymentSettings={methods:PaymentMethod[];instructions:string;expiryHours?:number};
export type Invoice={code:string;payment:PaymentSettings;storeName:string;claimedAt?:number;expiresAt?:number;expiredAt?:number};
export const defaultPayment:PaymentSettings={methods:[],instructions:''};
export type Order={fulfillment?:{method:FulfillmentMethod;address?:ShippingRequest['address']};tracking?:{courier:string;number:string;sentAt:number};shipping?:ReturnType<typeof acceptedShipping>;module?:ModuleId;notifications?:Partial<Record<NotifyStatus,OrderNotice>>;invoice?:Invoice;id:string;customerId:string;items:OrderLine[];total:number;currency:'IDR';status:OrderStatus;createdAt:number;updatedAt:number};
export type Bot={welcomeCatalogButton?:boolean;welcomeCatalogLabel?:string;enabled:boolean;welcome:string;fallback:string;catalogUrl?:string;aiEnabled?:boolean;catalogImages?:boolean;catalogCarousel?:boolean;storeName?:string;assistantName?:string;aiTone?:Tone;aiMemory?:boolean;catalogMissReply?:string;catalogEmptyReply?:string;aiSystemPrompt?:string;aiSalesInstructions?:string;aiClosingInstructions?:string;handoffReply?:string};
export type Tone="friendly"|"professional"|"casual";
export type HandoffReason='manual'|'fallback'|'order'|'payment'|'inquiry'|'shipping';
export type HandoffAlert={id:string;reason:HandoffReason;inquiryId?:string;productName?:string;invoiceCode?:string;total?:number;state:'queued'|'not_sent'|'sending'|'submitted'|'unknown';at:number;messageId?:string;failureReason?:'offline'|'recipient_unavailable';autoRetries?:number};
export type Handoff={customerId:string;requestedAt:number;updatedAt?:number;paused?:boolean;status?:'waiting'|'handling';reason?:HandoffReason;alerts?:HandoffAlert[]};
export type HandoffSettings={enabled:boolean;adminPhone:string;onFallback:boolean;onOrder:boolean;onPayment:boolean;pauseOnOrder:boolean;pauseOnPayment:boolean;onInquiry?:boolean;pauseOnInquiry?:boolean};
export const defaultHandoff:HandoffSettings={enabled:false,adminPhone:'',onFallback:true,onOrder:true,onPayment:true,pauseOnOrder:false,pauseOnPayment:true,onInquiry:true,pauseOnInquiry:true};
export type Inquiry={id:string;module:ModuleId;customerId:string;productId:string;productName:string;status:'new'|'contacted'|'closed';createdAt:number;updatedAt:number};
export type FAQ={id:string;question:string;answer:string};
export type Quote={moduleRevision?:number;token:string;expiresAt:number;items:OrderLine[];total:number;fulfillmentMethod?:FulfillmentMethod};
export type Incoming={id:string;jid:string;text:string;receivedAt:number;phone?:string;lid?:string};
export type CommerceEvent={id:string;type:'message.incoming';at:number;data:Incoming};
export const defaultBot:Bot={enabled:false,welcome:'Halo! Ketik KATALOG untuk melihat produk kami.',fallback:''};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
class ApiError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status}}
const fail=(status:number,message:string):never=>{throw new ApiError(status,message)};
const idPattern=/^[a-zA-Z0-9_-]{1,80}$/;
export const key=(kind:string,id:string)=>'ec:'+kind+':'+id;
const plain=(v:unknown,min:number,max:number)=>typeof v==='string'&&v.trim().length>=min&&v.length<=max;
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const ensureId=(v:unknown):string=>typeof v==='string'&&idPattern.test(v)?v:fail(400,'Invalid ID');
async function body(req:Request){
 // Limit even if Content-Length is absent.
 if(Number(req.headers.get('Content-Length'))>16384)fail(413,'Body too large');
 const reader=req.body?.getReader();if(!reader)return fail(400,'JSON body required');
 const decoder=new TextDecoder();let size=0,text='';
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return fail(413,'Body too large')}text+=decoder.decode(value,{stream:true})}text+=decoder.decode()}
 finally{reader.releaseLock()}
 let v:unknown;try{v=JSON.parse(text)}catch{return fail(400,'Invalid JSON')}
 if(!obj(v))return fail(400,'Object required');return v;
}
export const DIGITAL_TYPES=['','Software','Ebook','Template','Kursus','Lisensi','Jasa digital','Lainnya'];
export const productAvailable=(p:Product,quantity=1)=>p.active&&(!isDirectModule(productModule(p))||p.unlimitedStock===true||p.stock>=quantity);
export const inModule=(p:Product,module:ModuleId)=>productModule(p)===module;
export const availabilityLabel=(p:Product)=>!isDirectModule(productModule(p))?'Tersedia untuk konsultasi':p.unlimitedStock?'Tersedia (tanpa batas stok)':'Stok: '+p.stock;
export const digitalDetails=(p:Product)=>productModule(p)!=='digital'?moduleDetails(p):[p.digitalType&&'Jenis: '+p.digitalType,p.platform&&'Platform: '+p.platform,p.license&&'Lisensi: '+p.license,p.delivery&&'Akses: '+p.delivery].filter(Boolean).join('\n');
export function validateProduct(v:Record<string,unknown>,id:string):Product{
 const module=v.module===undefined?'digital':v.module;if(!isModule(module))return fail(400,'Modul produk tidak valid.');
 const direct=isDirectModule(module),mode=v.priceMode??(direct?'fixed':'ask');
 if(!['fixed','from','ask'].includes(mode as string)||(direct&&mode!=='fixed'))return fail(400,'Jenis harga tidak valid untuk modul.');
 const price=mode==='ask'?0:v.price,stock=direct?v.stock:0,unlimited=module==='digital'&&v.unlimitedStock===true;
 if(!plain(v.category??'',0,80)||!plain(v.name,1,120)||!plain(v.description??'',0,1000)||!integer(price,0,direct?1_000_000_000:1_000_000_000_000)||!integer(stock,0,1_000_000)||typeof (v.active??true)!=='boolean')return fail(400,'Data produk tidak valid.');
 if(module==='digital'&&(!DIGITAL_TYPES.includes((v.digitalType??'') as string)||!plain(v.license??'',0,100)||!plain(v.platform??'',0,100)||!plain(v.delivery??'',0,160)||typeof(v.unlimitedStock??false)!=='boolean'))return fail(400,'Invalid digital product details');
 const discountType=v.discountType??'none',discountValue=v.discountValue??0,promoStart=v.promoStart??0,promoEnd=v.promoEnd??0;
 if(!['none','percent','amount'].includes(discountType as string)||!integer(discountValue,0,discountType==='percent'?100:price as number)||!integer(promoStart,0,8640000000000000)||!integer(promoEnd,0,8640000000000000)||(promoStart&&promoEnd&&Number(promoEnd)<=Number(promoStart))||(discountType!=='none'&&(mode==='ask'||Number(discountValue)<=0)))return fail(400,'Diskon atau periode promo tidak valid.');
 const rawFulfillment=v.fulfillment??(module==='digital'?{delivery:false,pickup:false,cod:false}:{delivery:true,pickup:false,cod:false});if(!obj(rawFulfillment)||['delivery','pickup','cod'].some(k=>rawFulfillment[k]!==undefined&&typeof rawFulfillment[k]!=='boolean'))return fail(400,'Pengaturan metode pengiriman tidak valid.');const fulfillment:ProductFulfillment=module==='digital'?{delivery:false,pickup:false,cod:false}:{delivery:rawFulfillment.delivery!==false,pickup:rawFulfillment.pickup===true,cod:rawFulfillment.cod===true};if(module!=='digital'&&!availableFulfillment(fulfillment).length)return fail(400,'Aktifkan minimal satu metode pengiriman untuk produk fisik.');
 const details=validateModuleDetails(module,v.details);if(!details)return fail(400,'Kolom modul produk tidak valid (maksimal 160 karakter per kolom).');
 const links: {demoUrl?:string;landingPageUrl?:string;checkoutUrl?:string}={};
 for(const field of ['demoUrl','landingPageUrl','checkoutUrl'] as const){
  const value=v[field];if(value===undefined||value===''){links[field]='';continue;}
  if(!plain(value,1,500))return fail(400,'Invalid '+field+' URL');
  try{const u=new URL(value as string);if(u.protocol!=='https:'||u.username||u.password||u.href.length>500)return fail(400,field+' must be public HTTPS');links[field]=u.href;}catch{return fail(400,field+' must be public HTTPS')}
 }
 return {module,fulfillment,priceMode:mode as PriceMode,...(discountType!=='none'?{discountType:discountType as DiscountType,discountValue:Number(discountValue),promoStart:Number(promoStart),promoEnd:Number(promoEnd)}:{}),details,digitalType:module==='digital'?(v.digitalType as string|undefined)??'':'',license:module==='digital'?((v.license??'') as string).trim():'',platform:module==='digital'?((v.platform??'') as string).trim():'',delivery:module==='digital'?((v.delivery??'') as string).trim():'',...links,unlimitedStock:unlimited,id,name:(v.name as string).trim(),description:(v.description as string|undefined)??'',category:(v.category as string|undefined)??'',price:price as number,stock:stock as number,active:(v.active as boolean|undefined)??true,updatedAt:Date.now()};
}
export function validateItems(v:unknown):CartLine[]{
 if(!Array.isArray(v)||v.length>20)return fail(400,'Cart must contain at most 20 items');
 const ids=new Set<string>();return v.map(line=>{
  if(!obj(line)||!integer(line.quantity,1,100))return fail(400,'Invalid cart quantity');
  const productId=ensureId(line.productId);if(ids.has(productId))return fail(400,'Duplicate product in cart');ids.add(productId);
  return {productId,quantity:line.quantity as number};
 });
}
export function validatePayment(v:Record<string,unknown>):PaymentSettings{
 if(!Array.isArray(v.methods)||v.methods.length>4||!plain(v.instructions??'',0,300))return fail(400,'Maksimal 4 rekening/e-wallet dan 300 karakter instruksi.');
 const seen=new Set<string>();
 const line=(v:unknown,max:number)=>plain(v,1,max)&&!/[\r\n\x00-\x1f]/.test(v as string);
 const methods:PaymentMethod[]=v.methods.map((m,i)=>{
  if(!obj(m)||!['bank','wallet'].includes(m.kind as string)||!line(m.provider,40)||!line(m.holder,60)||!line(m.number,40)||!/^\+?[\d .()-]{5,39}$/.test((m.number as string).trim())||((m.number as string).match(/\d/g)??[]).length<5)return fail(400,'Metode '+(i+1)+': lengkapi jenis, bank/e-wallet, nomor (minimal 5 digit) dan nama pemilik yang valid.');
  const method={kind:m.kind as PaymentMethod['kind'],provider:(m.provider as string).trim(),number:(m.number as string).trim(),holder:(m.holder as string).trim()};
  const id=method.provider.toLowerCase()+':'+method.number.replace(/[^\d]/g,'');
  if(seen.has(id))return fail(400,'Metode pembayaran duplikat.');seen.add(id);return method;
 });
 const expiry=v.expiryHours??0;if(!integer(expiry,0,168))return fail(400,'Masa berlaku invoice harus 0–168 jam.');
 return {methods,instructions:((v.instructions??'') as string).trim(),...(expiry?{expiryHours:expiry}:{})};
}
export function nextOrderStatus(from:OrderStatus,to:unknown):to is OrderStatus{
 return to===from||(from==='pending'&&(to==='confirmed'||to==='cancelled'))||(from==='confirmed'&&(to==='processing'||to==='fulfilled'||to==='cancelled'))||(from==='processing'&&to==='fulfilled');
}
const limitFrom=(url:URL)=>Math.min(100,Math.max(1,Math.trunc(Number(url.searchParams.get('limit')??50))||50));
async function list<T>(db:DB,kind:string,url:URL){
 const prefix='ec:'+kind+':',limit=limitFrom(url),cursor=url.searchParams.get('cursor');
 if(cursor&&!cursor.startsWith(prefix))return fail(400,'Invalid cursor');
 const rows=await db.list<T>({prefix,limit:limit+1,...(cursor?{startAfter:cursor}:{})});
 const pairs=[...rows];return {items:pairs.slice(0,limit).map(([,v])=>v),nextCursor:pairs.length>limit?pairs[limit-1][0]:null};
}
async function requireCustomer(db:DB,id:string){if(!(await db.get<Customer>(key('customer',id))))return fail(404,'Customer not found')}
export async function commerceRequest(req:Request,db:DB,sendNotice?:NoticeSender):Promise<Response>{
 const url=new URL(req.url),parts=url.pathname.slice(PREFIX.length+1).split('/'),method=req.method;
 const [resource,id,action]=parts;
 try{
  if(resource==='crm')return await crmRequest(req,db,body);
  if(resource==='followup')return await followupRequest(req,db,body,sendNotice);
  if(parts.length>3)return json({error:'Not found'},404);
  if(resource==='business-module'&&!id){
   if(method==='GET')return json(await getBusiness(db));
   if(method==='PUT'){const v=await body(req);if(!isModule(v.activeModule))return fail(400,'Pilih modul bisnis yang valid.');if(v.unified!==undefined&&typeof v.unified!=='boolean')return fail(400,'Invalid unified mode');return json(await changeBusiness(db,v.activeModule,v.unified as boolean|undefined))}
  }
  if(resource==='inquiries'){
   if(!id&&method==='GET'){
    const requested=url.searchParams.get('module')??(await getBusiness(db)).activeModule;if(!isModule(requested))return fail(400,'Modul tidak valid.');
    const prefix='ec:inquiry:'+requested+'-',cursor=url.searchParams.get('cursor'),limit=limitFrom(url);
    if(cursor&&!cursor.startsWith(prefix))return fail(400,'Invalid cursor');const rows=[...await db.list<Inquiry>({prefix,limit:limit+1,...(cursor?{startAfter:cursor}:{})})];
    return json({items:rows.slice(0,limit).map(([,v])=>v),nextCursor:rows.length>limit?rows[limit-1][0]:null});
   }
   if(id&&!action&&method==='PUT'){ensureId(id);const v=await body(req);if(!['new','contacted','closed'].includes(v.status as string))return fail(400,'Status minat tidak valid.');
    const row=await db.transaction(async tx=>{const k=key('inquiry',id),old=await tx.get<Inquiry>(k);if(!old)return fail(404,'Minat tidak ditemukan.');if(old.status===v.status)return old;const next={...old,status:v.status as Inquiry['status'],updatedAt:Date.now()};await tx.put(k,next);return next});return json(row);
   }
  }
  if(resource==='products'){
   if(!id&&method==='GET'){
    const cfg=await getBusiness(db),requested=url.searchParams.get('module')??(cfg.unified?'all':cfg.activeModule);if(requested!=='all'&&!isModule(requested))return fail(400,'Modul tidak valid.');
    const limit=limitFrom(url),cursor=url.searchParams.get('cursor')??undefined;
    let rows:Map<string,Product>;try{rows=requested==='all'?await visibleProductPage(db,{...cfg,unified:true},limit+1,cursor):await productPage(db,requested,limit+1,cursor)}catch{return fail(400,'Invalid cursor')}
    const pairs=[...rows],page=pairs.slice(0,limit);return json({items:page.map(([,v])=>v).filter(p=>requested==='all'||inModule(p,requested)),nextCursor:pairs.length>limit?page.at(-1)?.[0]:null});
   }
   if(!id&&method==='POST'){
    const v=await body(req),m=v.module??(await getBusiness(db)).activeModule;if(!isModule(m))return fail(400,'Modul tidak valid.');const product=validateProduct({...v,module:m},productIdFor(m));await db.put(key('product',product.id),product);return json(product,201);
   }
   if(id&&action==='permanent'&&method==='DELETE'){
    ensureId(id);
    await db.transaction(async tx=>{
     const k=key('product',id),p=await tx.get<Product>(k);if(!p)return fail(404,'Product not found');
     if(p.active)return fail(409,'Arsipkan produk sebelum menghapus permanen.');
     for(const prefix of ['ec:order:','ec:cart:','ec:quote:','ec:inquiry:']){
      let cursor:string|undefined;
      for(;;){
       const rows=await tx.list<Order|Cart|Quote|Inquiry>({prefix,limit:100,...(cursor?{startAfter:cursor}:{})});
       for(const [rowKey,row] of rows){cursor=rowKey;if(('items' in row&&row.items.some(line=>line.productId===id))||('productId' in row&&row.productId===id))return fail(409,'Produk memiliki riwayat pesanan, keranjang, penawaran atau konsultasi. Pertahankan sebagai arsip.');}
       if(rows.size<100)break;
      }
     }
     await tx.delete(key('image',id));await tx.delete(k);
    });return json({deleted:true});
   }
   if(id&&!action){ensureId(id);const k=key('product',id);
    if(method==='GET'){const p=await db.get<Product>(k);return p?json(p):json({error:'Product not found'},404)}
    if(method==='PUT'){const v=await body(req);const p=await db.transaction(async tx=>{const old=await tx.get<Product>(k);if(!old)return fail(404,'Product not found');if(v.module!==undefined&&v.module!==productModule(old))return fail(409,'Modul produk tidak dapat dipindahkan. Buat produk baru pada modul tujuan.');const next={...validateProduct({...old,...v,module:productModule(old)},id),hasImage:old.hasImage??false};await tx.put(k,next);return next});return json(p)}
    if(method==='DELETE'){await db.transaction(async tx=>{const p=await tx.get<Product>(k);if(!p)return fail(404,'Product not found');await tx.put(k,{...p,active:false,updatedAt:Date.now()})});return json({active:false})}
   }
  }
  if(resource==='customers'){
   if(!id&&method==='GET')return json(await list<Customer>(db,'customer',url));
   if(!id&&method==='POST'){
    const v=await body(req);if(!validPhone(v.phone)||!plain(v.name,1,120))return fail(400,'Invalid customer');
    const customer:Customer={id:'pn-'+v.phone,name:(v.name as string).trim(),phone:v.phone,updatedAt:Date.now()};
    await db.transaction(async tx=>{const old=await tx.get<Customer>(key('customer',customer.id));await tx.put(key('customer',customer.id),{...old,...customer})});return json(customer,201);
   }
   if(id&&!action&&method==='GET'){const customer=await db.get<Customer>(key('customer',ensureId(id)));return customer?json(customer):json({error:'Customer not found'},404)}
  }
  if(resource==='shipping'){
   if(id&&action==='tracking'&&method==='PUT'){
    ensureId(id);const v=await body(req);
    if(!plain(v.number,1,100)||!plain(v.courier,1,100)||/[\x00-\x1f\x7f]/.test(String(v.number)+String(v.courier)))return fail(400,'Resi atau ekspedisi tidak valid');
    const order=await db.transaction(async tx=>{
     const k=key('order',id),o=await tx.get<Order>(k);
     if(!o?.shipping||!o.invoice||!['confirmed','processing'].includes(o.status))return fail(409,'Pesanan fisik belum siap dikirim');
     o.tracking={courier:String(v.courier).trim(),number:String(v.number).trim(),sentAt:Date.now()};o.updatedAt=Date.now();await tx.put(k,o);return o;
    });return json(order);
   }
   if(id&&action==='tracking-notify'&&method==='POST'){
    ensureId(id);if(!sendNotice)return fail(409,'WhatsApp tidak tersedia');
    const o=await db.get<Order>(key('order',id));
    if(!o?.tracking||!o.shipping||!o.invoice||!['confirmed','processing','fulfilled'].includes(o.status))return fail(409,'Resi belum tersedia');
    const jid=customerJid(o.customerId,await db.get<Customer>(key('customer',o.customerId)));if(!jid)return fail(409,'Chat pelanggan tidak ditemukan');
    const text='🚚 PESANAN DIKIRIM\\nInvoice: '+o.invoice.code+'\\nEkspedisi: '+o.tracking.courier+'\\nNomor resi: '+o.tracking.number;
    let sent:Awaited<ReturnType<NoticeSender>>;try{sent=await sendNotice(jid,text)}catch{sent={state:'unknown'}}
    if(sent.state!=='not_sent')await recordCrmOutgoing(db,o.customerId,'admin',text,sent.state);return json(sent);
   }
   if(!id&&method==='GET'){
    const prefix='ec:shipping:',cursor=url.searchParams.get('cursor'),limit=Math.min(50,limitFrom(url));
    if(cursor&&!cursor.startsWith(prefix))return fail(400,'Invalid cursor');
    const rows=[...await db.list<ShippingRequest>({prefix,limit:limit+1,...(cursor?{startAfter:cursor}:{})})];
    return json({items:rows.slice(0,limit).map(([,v])=>v),nextCursor:rows.length>limit?rows[limit-1][0]:null});
   }
   if(id&&!action&&method==='PUT'){
    ensureId(id);const v=await body(req);
    const request=await db.transaction(async tx=>{
     const old=await tx.get<ShippingRequest>(key('shipping',id));if(!old)return fail(404,'Permintaan ongkir tidak ditemukan');
     if(v.requestId!==old.id||v.updatedAt!==old.updatedAt)return fail(409,'Permintaan berubah; muat ulang');
     const cfg=await getBusiness(tx),context=await shippingContext(tx,id,cfg);
     if(!context.required||old.basis!==shippingBasis(context.basis))return fail(409,'Keranjang berubah; pelanggan perlu meminta ongkir kembali');
     let next:ShippingRequest;
     try{next=offerShipping(old,{courier:v.courier,fee:v.fee,estimate:v.estimate})}catch{return fail(400,'Ongkir atau ekspedisi tidak valid')}
     await tx.put(key('shipping',id),next);await tx.delete(catalogKey('quote',id,cartModule(cfg)));return next;
    });
    return json(request);
   }
   if(id&&action==='notify'&&method==='POST'){
    ensureId(id);if(!sendNotice)return fail(409,'WhatsApp tidak tersedia');
    const request=await db.get<ShippingRequest>(key('shipping',id));
    if(!request?.offer||request.offer.expiresAt<=Date.now())return fail(409,'Penawaran tidak tersedia');
    const cfg=await getBusiness(db);
    const context=await db.transaction(tx=>shippingContext(tx,id,cfg));
    if(!context.required||request.basis!==shippingBasis(context.basis))return fail(409,'Keranjang berubah');
    const customer=await db.get<Customer>(key('customer',id)),jid=customerJid(id,customer);if(!jid)return fail(409,'Chat pelanggan tidak ditemukan');
    const text='🚚 Ongkir tersedia: '+request.offer.courier+' — Rp'+request.offer.fee.toLocaleString('id-ID')+'\\nTotal: Rp'+shippingTotal(context.actual.total,request.offer.fee).toLocaleString('id-ID')+'\\nKetik CHECKOUT untuk memeriksa dan mengonfirmasi pesanan.';
    let sent:Awaited<ReturnType<NoticeSender>>;try{sent=await sendNotice(jid,text)}catch{sent={state:'unknown'}}
    if(sent.state!=='not_sent')await recordCrmOutgoing(db,id,'admin',text,sent.state);
    return json(sent);
   }
  }
  if(resource==='carts'&&!id&&method==='GET'){
   const cfg=await getBusiness(db);if(!checkoutEnabled(cfg))return json({items:[],nextCursor:null,module:cfg.activeModule});
   const prefix='ec:cart:',limit=Math.min(20,limitFrom(url)),cursor=url.searchParams.get('cursor');
   if(cursor&&!cursor.startsWith(prefix))return fail(400,'Invalid cursor');
   const pairs=[...await db.list<Cart>({prefix,limit:limit+1,...(cursor?{startAfter:cursor}:{})})];
   const items=await Promise.all(pairs.slice(0,limit).filter(([k,c])=>c.items?.length&&k===catalogKey('cart',c.customerId,cartModule(cfg))).map(async([,c])=>{
    const customer=await db.get<Customer>(key('customer',c.customerId));
    const lines=await Promise.all(c.items.map(async line=>{const p=await db.get<Product>(key('product',line.productId));const available=!!p&&purchasable(p,cfg)&&productAvailable(p,line.quantity);return {productId:line.productId,name:p?.name??'Produk tidak ditemukan',quantity:line.quantity,price:p?effectivePrice(p):0,available}}));
    return {customerId:c.customerId,name:customer?.name??'',phone:customer?.phone??'',updatedAt:c.updatedAt,items:lines,total:lines.reduce((n,l)=>n+l.price*l.quantity,0)};
   }));
   return json({items,nextCursor:pairs.length>limit?pairs[limit-1][0]:null,module:cfg.activeModule});
  }
  if(resource==='carts'&&id&&!action){
   ensureId(id);await requireCustomer(db,id);
   if(method==='GET'){const cfg=await getBusiness(db);if(!checkoutEnabled(cfg))return json({customerId:id,items:[],updatedAt:0});return json(await db.transaction(tx=>readShoppingCart(tx,id,cfg))??{customerId:id,items:[],updatedAt:0})}
   if(method==='PUT'){const v=await body(req),items=validateItems(v.items);const cart=await db.transaction(async tx=>{
    const cfg=await getBusiness(tx);if(!checkoutEnabled(cfg))return fail(409,'Modul ini menggunakan konsultasi, bukan keranjang.');
    for(const line of items){const p=await tx.get<Product>(key('product',line.productId));if(!p||!purchasable(p,cfg)||!productAvailable(p,line.quantity))return fail(409,'Produk tidak tersedia pada modul aktif.')}
    await readShoppingCart(tx,id,cfg);const row={customerId:id,items,updatedAt:Date.now()};await tx.put(catalogKey('cart',id,cartModule(cfg)),row);await tx.delete(catalogKey('quote',id,cartModule(cfg)));return row;
   });return json(cart)}
  }
  if(resource==='payment'&&!id){
   if(method==='GET')return json(await db.get<PaymentSettings>('ec:payment')??defaultPayment);
   if(method==='PUT'){const settings=validatePayment(await body(req));await saveSettings(db,'ec:payment',settings);return json(settings)}
  }
  if(resource==='invoices'&&!id&&method==='GET'){
   const indexed=await list<string>(db,'invoice-list',url);
   const rows=await Promise.all(indexed.items.map(id=>db.get<Order>(key('order',id))));
   return json({items:rows.filter(o=>o?.invoice),nextCursor:indexed.nextCursor});
  }
  if(resource==='orders'){
   if(!id&&method==='GET')return json(await list<Order>(db,'order',url));
   if(!id&&method==='POST'){
    const v=await body(req),customerId=ensureId(v.customerId),idem=ensureId(req.headers.get('Idempotency-Key'));
    const order=await checkoutOrder(db,customerId,idem);return json(order,201);
   }
   if(id){ensureId(id);const k=key('order',id);
    if(!action&&method==='GET'){const row=await db.get<Order>(k);return row?json(row):json({error:'Order not found'},404)}
    if(action==='notify'&&method==='POST'){
     const v=await body(req);if(!isNoticeStatus(v.status)||!sendNotice)return fail(400,'Notifikasi tidak tersedia.');
     const status=v.status;
     await db.transaction(async tx=>{
      const row=await tx.get<Order>(k);if(!row?.invoice)return fail(404,'Invoice not found');
      if(row.status!==status)return fail(409,'Notifikasi bukan untuk status aktif.');
      const n=row.notifications?.[status];
      if(!n&&status==='confirmed'&&v.confirmMissing===true){
       // Older invoices have no send history. Admin must first verify the chat.
       row.notifications={...row.notifications,confirmed:{state:'not_sent',at:Date.now()}};await tx.put(k,row);
      }else if(n?.state!=='not_sent')return fail(409,'Notifikasi ini sudah dicoba atau belum dikonfirmasi.');
     });
     return json(await notifyOrder(db,id,status,sendNotice));
    }
    if(action==='confirm-notice'&&method==='POST'){
     const v=await body(req);if(v.status!=='confirmed'||v.confirm!==true)return fail(400,'Konfirmasi manual diperlukan.');
     const row=await db.transaction(async tx=>{
      const old=await tx.get<Order>(k);if(!old?.invoice)return fail(404,'Invoice not found');
      if(old.status!=='confirmed')return fail(409,'Invoice harus berstatus pembayaran terverifikasi.');
      const n=old.notifications?.confirmed;
      if(n?.state==='submitted'||n?.state==='manual_confirmed')return old;
      old.notifications={...old.notifications,confirmed:{state:'manual_confirmed',at:Date.now(),...(n?.messageId?{messageId:n.messageId}:{})}};
      await tx.put(k,old);return old;
     });return json(row);
    }
    if(action==='status'&&method==='PUT'){
     const v=await body(req);const result=await db.transaction(async tx=>{
      const old=await tx.get<Order>(k);if(!old)return fail(404,'Order not found');
      if(!nextOrderStatus(old.status,v.status))return fail(409,'Invalid order status transition');
      if(old.status===v.status)return {order:old,changed:false};
      // Invoice workflow cannot skip processing or cancel a verified payment.
      if(old.invoice&&old.status==='confirmed'&&v.status!=='processing')return fail(409,'Mulai proses pesanan terlebih dahulu.');
      if(old.invoice&&old.status==='confirmed'&&v.status==='processing'&&!['submitted','manual_confirmed'].includes(old.notifications?.confirmed?.state??''))return fail(409,'Kirim notifikasi pembayaran terverifikasi atau konfirmasi sudah diberitahukan secara manual sebelum memproses pesanan.');
      if(v.status==='cancelled')for(const line of old.items){
       if(line.stockReserved===false)continue;
       const pk=key('product',line.productId),p=await tx.get<Product>(pk);if(!p)return fail(409,'Product missing');
       await tx.put(pk,{...p,stock:p.stock+line.quantity,updatedAt:Date.now()});
      }
      const order:Order={...old,status:v.status,updatedAt:Date.now()};
      if(old.invoice&&isNoticeStatus(v.status))order.notifications={...old.notifications,[v.status]:{state:'not_sent',at:Date.now()}};
      await tx.put(k,order);if(v.status==='confirmed'||v.status==='fulfilled')await promoteCrmInTransaction(tx,order.customerId,'customer');return {order,changed:true};
     });
     if(result.changed)await followupOrderChanged(db,result.order);
     // Status commit is independent of transport. A failed notification must
     // never roll back a real payment verification.
     if(result.changed&&result.order.invoice&&isNoticeStatus(result.order.status)&&sendNotice)return json(await notifyOrder(db,id,result.order.status,sendNotice));
     return json(result.order);
    }
   }
  }
  if(resource==='chatbot'&&!id){
   if(method==='GET')return json(await db.get<Bot>('ec:bot')??defaultBot);
   if(method==='PUT'){const v=await body(req);if(typeof v.enabled!=='boolean'||!plain(v.welcome,1,1000)||!plain(v.fallback??'',0,1000)||typeof(v.aiEnabled??false)!=='boolean'||typeof(v.catalogImages??false)!=='boolean'||typeof(v.catalogCarousel??false)!=='boolean'||(v.catalogCarousel===true&&v.catalogImages!==true))return fail(400,'Invalid chatbot settings');
    let catalogUrl='';if(v.catalogUrl!==undefined&&v.catalogUrl!==''){if(!plain(v.catalogUrl,1,500))return fail(400,'Invalid catalog URL');try{const u=new URL(v.catalogUrl as string);if(u.protocol!=='https:'||u.username||u.password)return fail(400,'Catalog URL must be HTTPS');catalogUrl=u.href}catch{return fail(400,'Invalid catalog URL')}}
    const bot=await db.transaction(async tx=>{const previous=await tx.get<Bot>('ec:bot'),old=previous??defaultBot;
    const storeName=v.storeName??old.storeName??'',assistantName=v.assistantName??old.assistantName??'',aiTone=v.aiTone??old.aiTone??'friendly',aiMemory=v.aiMemory??old.aiMemory??false;
    if(!plain(storeName,0,80)||!plain(assistantName,0,40)||!['friendly','professional','casual'].includes(aiTone as string)||typeof aiMemory!=='boolean')return fail(400,'Invalid assistant settings');
    const welcomeCatalogButton=v.welcomeCatalogButton??old.welcomeCatalogButton??true,welcomeCatalogLabel=v.welcomeCatalogLabel??old.welcomeCatalogLabel??'Katalog Produk';
    if(typeof welcomeCatalogButton!=='boolean'||!plain(welcomeCatalogLabel,1,20)||!(welcomeCatalogLabel as string).trim())return fail(400,'Pengaturan tombol katalog tidak valid.');
    const catalogMissReply=v.catalogMissReply===undefined?old.catalogMissReply??'':v.catalogMissReply,catalogEmptyReply=v.catalogEmptyReply===undefined?old.catalogEmptyReply??'':v.catalogEmptyReply;
    if(!plain(catalogMissReply,0,1000)||!plain(catalogEmptyReply,0,1000))return fail(400,'Balasan katalog maksimal 1000 karakter.');
    const preferences={aiSystemPrompt:v.aiSystemPrompt===undefined?old.aiSystemPrompt??'':v.aiSystemPrompt,aiSalesInstructions:v.aiSalesInstructions===undefined?old.aiSalesInstructions??'':v.aiSalesInstructions,aiClosingInstructions:v.aiClosingInstructions===undefined?old.aiClosingInstructions??'':v.aiClosingInstructions,handoffReply:v.handoffReply===undefined?old.handoffReply??'':v.handoffReply};
    if(!plain(preferences.aiSystemPrompt,0,2000)||!plain(preferences.aiSalesInstructions,0,1000)||!plain(preferences.aiClosingInstructions,0,1000)||!plain(preferences.handoffReply,0,500))return fail(400,'Instruksi AI melebihi batas atau tidak valid.');
    const bot:Bot={welcomeCatalogButton,welcomeCatalogLabel:(welcomeCatalogLabel as string).trim(),aiSystemPrompt:(preferences.aiSystemPrompt as string).trim(),aiSalesInstructions:(preferences.aiSalesInstructions as string).trim(),aiClosingInstructions:(preferences.aiClosingInstructions as string).trim(),handoffReply:(preferences.handoffReply as string).trim(),catalogMissReply:(catalogMissReply as string).trim(),catalogEmptyReply:(catalogEmptyReply as string).trim(),storeName:(storeName as string).trim(),assistantName:(assistantName as string).trim(),aiTone:aiTone as Tone,aiMemory,enabled:v.enabled as boolean,welcome:v.welcome as string,fallback:(v.fallback as string|undefined)??'',catalogUrl,aiEnabled:(v.aiEnabled as boolean|undefined)??false,catalogImages:(v.catalogImages as boolean|undefined)??false,catalogCarousel:(v.catalogCarousel as boolean|undefined)??false};await writeSettingsIfChanged(tx,'ec:bot',bot,previous);return bot});return json(bot)}
  }
  if(resource==='handoff-settings'&&id==='test'&&!action&&method==='POST'&&sendNotice){
   const cfg=await db.transaction(async tx=>{
    const settings=await tx.get<HandoffSettings>('ec:handoff-settings')??defaultHandoff;
    if(!settings.enabled||!validPhone(settings.adminPhone))return fail(409,'Aktifkan notifikasi dan simpan nomor WhatsApp admin terlebih dahulu.');
    const now=Date.now(),last=await tx.get<number>('ec:handoff-test-at')??0;
    if(now-last<60000)return fail(429,'Tunggu satu menit sebelum menguji ulang.');
    await tx.put('ec:handoff-test-at',now);return settings;
   });
   let outcome:Awaited<ReturnType<NoticeSender>>;
   try{outcome=await sendNotice(cfg.adminPhone+'@s.whatsapp.net','*TES HANDOFF ADMIN*\nNotifikasi dari WA Chatbot AI Sales Assistant. Ini hanya pengujian, bukan permintaan pelanggan.')}catch{outcome={state:'unknown'}}
   return json(outcome);
  }
  if(resource==='handoff-settings'&&!id){
   if(method==='GET')return json({...defaultHandoff,...await db.get<HandoffSettings>('ec:handoff-settings')});
   if(method==='PUT'){const v=await body(req);const settings=validateHandoffSettings(v);await saveSettings(db,'ec:handoff-settings',settings);return json(settings)}
  }
  if(resource==='handoffs'){
   if(!id&&method==='GET')return json(await list<Handoff>(db,'handoff',url));
   if(id){ensureId(id);
    if(!action&&method==='DELETE'){await db.delete(key('handoff',id));return json({paused:false})}
    if(action==='takeover'&&method==='POST'){
     const row=await db.transaction(async tx=>{const h=await tx.get<Handoff>(key('handoff',id));if(!h&&!customerJid(id,await tx.get<Customer>(key('customer',id))))return fail(404,'Chat pelanggan tidak ditemukan.');const next={...(h??{customerId:id,requestedAt:Date.now(),reason:'manual' as const}),paused:true,status:'handling' as const,updatedAt:Date.now()};await tx.put(key('handoff',id),next);return next});return json(row);
    }
    if(action==='notify'&&method==='POST'&&sendNotice){
     const cfg=await db.get<HandoffSettings>('ec:handoff-settings')??defaultHandoff;
     if(!cfg.enabled||!validPhone(cfg.adminPhone))return fail(409,'Aktifkan notifikasi dan simpan nomor admin terlebih dahulu.');
     const h=await db.get<Handoff>(key('handoff',id));if(!h)return fail(404,'Handoff not found');
     if(!h.alerts?.some(a=>a.state==='queued'||a.state==='not_sent')){
      if(h.alerts?.length)return fail(409,'Notifikasi sudah dicoba. Periksa chat WhatsApp terlebih dahulu.');
      // Backfill old manual cases created before notification was activated.
      await db.transaction(async tx=>{const old=await tx.get<Handoff>(key('handoff',id));if(!old||old.alerts?.length)return;old.alerts=[{id:'manual',reason:old.reason??'manual',state:'queued',at:Date.now()}];await tx.put(key('handoff',id),old)});
     }
     await notifyHandoff(db,id,sendNotice,true);return json(await db.get<Handoff>(key('handoff',id))??{paused:false});
    }
    if(action==='reply'&&method==='POST'&&sendNotice){
     const v=await body(req);if(!plain(v.text,1,1000))return fail(400,'Balasan maksimal 1000 karakter.');
     const h=await db.get<Handoff>(key('handoff',id));if(!h||h.paused===false||h.status!=='handling')return fail(409,'Ambil alih chat dahulu.');
     const customer=await db.get<Customer>(key('customer',id)),jid=customerJid(id,customer);if(!jid)return fail(409,'Chat pelanggan tidak ditemukan.');
     let sent:Awaited<ReturnType<NoticeSender>>;try{sent=await sendNotice(jid,(v.text as string).trim())}catch{sent={state:'unknown'}}if(sent.state!=='not_sent')await recordCrmOutgoing(db,id,'admin',(v.text as string).trim(),sent.state);return json(sent);
    }
   }
  }
  if(resource==='knowledge'&&!id){
   if(method==='GET'){const cfg=await getBusiness(db);return json({items:await db.get<FAQ[]>(faqKey(cfg.activeModule))??[],module:cfg.activeModule,revision:cfg.revision});}
   if(method==='PUT'){
    const v=await body(req);if(!Array.isArray(v.items)||v.items.length>30)return fail(400,'At most 30 FAQ entries');
    const items:FAQ[]=v.items.map(entry=>{if(!obj(entry)||!plain(entry.question,1,160)||!plain(entry.answer,1,800))return fail(400,'Invalid FAQ');return {id:crypto.randomUUID(),question:(entry.question as string).trim(),answer:(entry.answer as string).trim()}});
    const result=await db.transaction(async tx=>{const current=await getBusiness(tx);if(v.revision!==undefined&&v.revision!==current.revision)return fail(409,'Modul berubah. Muat ulang Knowledge Base.');const k=faqKey(current.activeModule),previous=await tx.get<FAQ[]>(k);if(previous&&previous.length===items.length&&previous.every((f,i)=>f.question===items[i].question&&f.answer===items[i].answer))return {items:previous,module:current.activeModule,revision:current.revision};await tx.put(k,items);return {items,module:current.activeModule,revision:current.revision}});return json(result);
   }
  }
  if(resource==='events'&&!id&&method==='GET')return json(await list<CommerceEvent>(db,'event',url));
  return json({error:'Not found'},404);
 }catch(e){return e instanceof ApiError?json({error:e.message},e.status):json({error:'Storage operation failed'},500)}
}
// Deduplicate before any reply. No re-send of an uncertain reply, and no group/history automation.
export type CaptureStats={duplicate:boolean;customerWriteAvoided:boolean;followupEligible:boolean};
export function incomingKeys(item:Incoming){
 // A verified PN/LID mapping lets the same WhatsApp message be recognized
 // across device suffixes and alternate addresses. Keep legacy raw keys readable.
 const phone=pnFromJid(item.jid)??(validPhone(item.phone)?item.phone:undefined);
 const lid=normalizeLid(item.jid)??normalizeLid(item.lid);
 const canonical=phone?phone+'@s.whatsapp.net':lid??item.jid;
 const addresses=[canonical,item.jid,...(lid?[lid]:[])];
 return [...new Set(addresses)].map(jid=>'msg:'+encodeURIComponent(jid)+':'+encodeURIComponent(item.id));
}
export async function captureIncoming(db:DB,item:Incoming,onCapture:(stats:CaptureStats)=>void=()=>{}):Promise<CommerceEvent|undefined>{
 const keys=incomingKeys(item);
 const result=await db.transaction(async tx=>{
  for(const k of keys)if(await tx.get(k))return {duplicate:true,customerWriteAvoided:false,followupEligible:false,event:undefined};
  await tx.put(keys[0],item);
  const customerId=customerIdOf(item),ck=key('customer',customerId),old=await tx.get<Customer>(ck);
  // Preserve the exact inbox/event times. Customer last activity is at most
  // a minute coarser during a burst; identity changes are stored immediately.
  const phone=item.phone??old?.phone,lid=normalizeLid(item.lid)??normalizeLid(item.jid)??old?.lid;
  const unchanged=!!old&&!old.crmHidden&&old.phone===phone&&old.lid===lid&&old.jid===item.jid&&item.receivedAt>=old.updatedAt&&item.receivedAt-old.updatedAt<60_000;
  if(!unchanged){const next:Customer={...old,id:customerId,name:old?.name??'',phone,jid:item.jid,lid,...(old?{}:{firstSeenAt:item.receivedAt}),updatedAt:Math.max(item.receivedAt,old?.updatedAt??0)};delete next.crmHidden;await tx.put(ck,next)}
  const followupEligible=await captureFollowupInbound(tx,customerId,item);
  const id=String(item.receivedAt).padStart(13,'0')+'-'+crypto.randomUUID();
  const event:CommerceEvent={id,type:'message.incoming',at:item.receivedAt,data:item};
  await tx.put(key('event',id),event);return {duplicate:false,customerWriteAvoided:unchanged,followupEligible,event};
 });
 onCapture({duplicate:result.duplicate,customerWriteAvoided:result.customerWriteAvoided,followupEligible:result.followupEligible});
 return result.event;
}
export async function chatbotReply(db:DB,text:string):Promise<string|undefined>{
 const bot=await db.get<Bot>('ec:bot')??defaultBot;if(!bot.enabled)return;
 const input=text.trim().toLowerCase();
 if(['halo','hai','hi','menu','start'].includes(input))return bot.welcome;
 if(['katalog','produk','catalog'].includes(input)){
  const cfg=await getBusiness(db),rows=await visibleProductPage(db,cfg,50);
  const products=[...rows.values()].filter(p=>visibleProduct(p,cfg)&&productAvailable(p)).slice(0,10);
  return products.length?('Katalog produk:\n'+products.map(p=>p.name+' — '+productPrice(p)).join('\n')).slice(0,2000):'Belum ada produk tersedia.';
 }
 return bot.fallback||undefined;
}

export const customerIdOf=(item:Incoming)=>item.phone?'pn-'+item.phone:'lid-'+item.jid.split('@')[0].split(':')[0];
// Merge legacy per-type carts lazily, in the same transaction as checkout.
export async function readShoppingCart(tx:DurableObjectTransaction,customerId:string,cfg:BusinessSettings):Promise<Cart|undefined>{
 const k=catalogKey('cart',customerId,cartModule(cfg)),base=await tx.get<Cart>(k);
 if(!cfg.unified)return base;
 const legacyKeys=(Object.keys(MODULES) as ModuleId[]).filter(m=>m!=='digital'&&isDirectModule(m)).map(m=>catalogKey('cart',customerId,m));
 const legacy=await Promise.all(legacyKeys.map(async key=>({key,cart:await tx.get<Cart>(key)})));
 const existing=legacy.filter(row=>row.cart);
 if(!existing.length)return base;
 const items=new Map<string,number>();
 for(const cart of [base,...existing.map(row=>row.cart)])for(const line of cart?.items??[])items.set(line.productId,(items.get(line.productId)??0)+line.quantity);
 if(items.size>20||[...items.values()].some(q=>q>100))return fail(409,'Keranjang lama melebihi batas gabungan. Hubungi admin; data keranjang tetap tersimpan.');
 const merged:Cart={customerId,items:[...items].map(([productId,quantity])=>({productId,quantity})),updatedAt:Math.max(base?.updatedAt??0,...existing.map(row=>row.cart!.updatedAt))};
 await tx.put(k,merged);
 await tx.delete(catalogKey('quote',customerId,cartModule(cfg)));
 for(const row of existing)await tx.delete(row.key);
 return merged;
}
export async function cartQuote(tx:DurableObjectTransaction,customerId:string,cfg?:BusinessSettings):Promise<{items:OrderLine[];total:number}>{
 cfg??=await getBusiness(tx);if(!checkoutEnabled(cfg))return fail(409,'Modul ini menggunakan konsultasi, bukan checkout.');
 const cart=await readShoppingCart(tx,customerId,cfg);if(!cart||cart.items.length===0)return fail(409,'Cart empty');
 const lines:OrderLine[]=[];let total=0;
 for(const line of cart.items){
  const p=await tx.get<Product>(key('product',line.productId));
  if(!p||!purchasable(p,cfg)||!productAvailable(p,line.quantity))return fail(409,'Product unavailable or insufficient stock');
  const unitPrice=effectivePrice(p),subtotal=unitPrice*line.quantity;total+=subtotal;
  if(!Number.isSafeInteger(total))return fail(400,'Total too large');
  lines.push({...line,name:p.name,unitPrice,subtotal,...(p.unlimitedStock?{stockReserved:false as const}:{})});
 }
 return {items:lines,total};
}
export async function shippingContext(tx:DurableObjectTransaction,customerId:string,cfg:BusinessSettings){
 const cart=await readShoppingCart(tx,customerId,cfg);
 const actual=await cartQuote(tx,customerId,cfg);
 const products=await Promise.all(actual.items.map(line=>tx.get<Product>(key('product',line.productId))));
 const physical=requiresShipping(products.map(p=>p?.module));
 const methods=physical?products.filter((p):p is Product=>!!p&&requiresShipping([p.module])).map(p=>availableFulfillment(p.fulfillment??{delivery:true})).reduce((a,b)=>a.filter(m=>b.includes(m)),['delivery','pickup','cod'] as FulfillmentMethod[]):[];
 const basis:ShippingBasis={items:actual.items,cartUpdatedAt:cart!.updatedAt,moduleRevision:cfg.revision};
 return {actual,basis,required:physical,methods};
}
export async function checkoutOrder(db:DB,customerId:string,idem:string,confirmToken?:string):Promise<Order>{
 return db.transaction(async tx=>{
  const cfg=await getBusiness(tx);if(!checkoutEnabled(cfg))return fail(409,'Modul ini menggunakan konsultasi, bukan checkout.');
  const ik=catalogKey('checkout',customerId,cartModule(cfg))+':'+idem,existing=await tx.get<string>(ik);
  if(existing){const old=await tx.get<Order>(key('order',existing));if(!old)return fail(409,'Order unavailable');return old}
  if(!(await tx.get<Customer>(key('customer',customerId))))return fail(404,'Customer not found');
  const actual=await cartQuote(tx,customerId,cfg);
  if(confirmToken){
   const quote=await tx.get<Quote>(catalogKey('quote',customerId,cartModule(cfg)));
   if(!quote||!correctRevision(quote,cfg)||quote.token!==confirmToken||quote.expiresAt<Date.now()||quote.total!==actual.total||JSON.stringify(quote.items)!==JSON.stringify(actual.items))return fail(409,'Quote expired or cart/price changed');
  }
  if((await shippingContext(tx,customerId,cfg)).required)return fail(409,'Produk fisik memerlukan konfirmasi ongkir melalui checkout invoice.');
  const order=await persistOrder(tx,customerId,actual,undefined,cfg);
  await tx.put(ik,order.id);if(confirmToken)await openHandoff(tx,customerId,'order',order);return order;
 });
}


async function persistOrder(tx:DurableObjectTransaction,customerId:string,actual:{items:OrderLine[];total:number},invoice?:Invoice,cfg?:BusinessSettings){
 cfg??=await getBusiness(tx);if(!checkoutEnabled(cfg))return fail(409,'Modul ini menggunakan konsultasi.');
 if(!(await tx.get<Customer>(key('customer',customerId))))return fail(404,'Customer not found');
 for(const line of actual.items){
  const pk=key('product',line.productId),p=await tx.get<Product>(pk);
  if(!p||!purchasable(p,cfg)||!productAvailable(p,line.quantity))return fail(409,'Product unavailable or insufficient stock');
  if(line.stockReserved===false)continue;
  await tx.put(pk,{...p,stock:p.stock-line.quantity,updatedAt:Date.now()});
 }
 const now=Date.now(),order:Order={id:crypto.randomUUID(),customerId,...(cfg.unified?{}:{module:cfg.activeModule}),...actual,currency:'IDR',status:'pending',createdAt:now,updatedAt:now,...(invoice?{invoice}:{})};
 await tx.put(key('order',order.id),order);await promoteCrmInTransaction(tx,customerId,'closing');await tx.delete(catalogKey('cart',customerId,cartModule(cfg)));await tx.delete(catalogKey('quote',customerId,cartModule(cfg)));return order;
}
export async function latestInvoice(tx:DurableObjectTransaction|DB,customerId:string){
 const id=await tx.get<string>(key('latest-invoice',customerId));
 const o=id?await tx.get<Order>(key('order',id)):undefined;return o?.customerId===customerId&&o.invoice?o:undefined;
}
// One unpaid invoice per customer; immutable payment and price snapshot, atomic stock reservation.
export async function createInvoice(tx:DurableObjectTransaction,customerId:string,payment:PaymentSettings,storeName:string,shippingToken?:string,fulfillmentMethod?:FulfillmentMethod){
 const cfg=await getBusiness(tx);if(!checkoutEnabled(cfg))return fail(409,'Modul ini menggunakan konsultasi, bukan invoice.');
 const active=await latestInvoice(tx,customerId);
 if(active?.status==='pending')return active;
 if(!payment.methods.length)return fail(409,'Payment methods not configured');
 const actual=await cartQuote(tx,customerId,cfg);
 if(actual.items.reduce((n,line)=>n+line.name.length+60,0)>950)return fail(409,'Invoice too long');
 const sequenceKey='ec:invoice-sequence';
 const last=await tx.get<number>(sequenceKey)??0;
 if(!Number.isSafeInteger(last)||last<0||last>=99_999_999)return fail(409,'Nomor urut invoice tidak tersedia');
 let next=last+1,code='INV-'+String(next).padStart(8,'0');
 while(await tx.get(key('invoice-code',code))){
  if(next>=99_999_999)return fail(409,'Nomor urut invoice habis');
  code='INV-'+String(++next).padStart(8,'0');
 }
 await tx.put(sequenceKey,next);
 const expiry=payment.expiryHours;
 const invoice:Invoice={code,payment,...(typeof expiry==='number'&&integer(expiry,1,168)?{expiresAt:Date.now()+expiry*3600000}:{}),storeName:storeName.trim().replace(/[\r\n]/g,' ').slice(0,80)};
 const context=await shippingContext(tx,customerId,cfg);
 let shipping:ReturnType<typeof acceptedShipping>|undefined;
 let fulfillment:Order['fulfillment'];
 if(context.required){
  if(!fulfillmentMethod||!context.methods.includes(fulfillmentMethod))return fail(409,'Pilih metode pengiriman yang tersedia untuk semua produk di keranjang.');
  if(fulfillmentMethod==='delivery'){
   if(!shippingToken)return fail(409,'Ongkir belum dikonfirmasi');
   shipping=acceptedShipping(await tx.get<ShippingRequest>(key('shipping',customerId)),customerId,context.basis,shippingToken);
   fulfillment={method:fulfillmentMethod,address:shipping.address};
  }else if(fulfillmentMethod==='cod'){
   const request=await tx.get<ShippingRequest>(key('shipping',customerId));if(!request||request.customerId!==customerId||request.basis!==shippingBasis(context.basis))return fail(409,'Alamat pengiriman belum tersedia atau keranjang berubah.');
   fulfillment={method:fulfillmentMethod,address:request.address};
  }else fulfillment={method:fulfillmentMethod};
 }
 const order=await persistOrder(tx,customerId,{...actual,total:shippingTotal(actual.total,shipping?.fee??0)},invoice,cfg);
 if(fulfillment)order.fulfillment=fulfillment;
 if(shipping)order.shipping=shipping;
 if(fulfillment||shipping){await tx.put(key('order',order.id),order);await tx.delete(key('shipping',customerId));await tx.delete(key('fulfillment',customerId));}
 if(invoice.expiresAt)await tx.put('wa-recovery:expiry-enabled',true);
 const index=String(9_999_999_999_999-order.createdAt).padStart(13,'0')+':'+order.id;
 await tx.put(key('invoice-code',code),order.id);await tx.put(key('latest-invoice',customerId),order.id);await tx.put(key('invoice-list',index),order.id);await openHandoff(tx,customerId,'order',order);return order;
}
export async function claimInvoice(db:DB,customerId:string,code?:string){
 return db.transaction(async tx=>{
  const id=code?await tx.get<string>(key('invoice-code',code.toUpperCase())):await tx.get<string>(key('latest-invoice',customerId));
  const order=id?await tx.get<Order>(key('order',id)):undefined;
  if(!order?.invoice||order.customerId!==customerId)return undefined;
  if((order.status==='pending'||(order.status==='cancelled'&&order.invoice.expiredAt!==undefined))&&order.invoice.claimedAt===undefined){order.invoice.claimedAt=Date.now();order.updatedAt=Date.now();await tx.put(key('order',order.id),order);await openHandoff(tx,customerId,'payment',order)}
  return order;
 });
}


// Notify only the recorded private chat for this invoice, never an admin-supplied target.
function noticeText(o:Order,status:NotifyStatus,name?:string){
 const code=o.invoice!.code,salutation='Kak'+(name?.trim()?' '+name.trim():'');
 if(status==='confirmed'){
  const base= '✅ *Pembayaran Terverifikasi*\n\nTerima kasih, '+salutation+'! Pembayaran invoice *'+code+'* sebesar Rp'+o.total.toLocaleString('id-ID')+' telah diverifikasi oleh admin. Pesanan Kakak akan segera diproses.';
  const modules=new Set<ModuleId>(o.items.map(item=>{
   const match=/^zmod-([^-]+)-/.exec(item.productId);
   return match&&isModule(match[1])?match[1]:o.module??'digital';
  }));
  if(!modules.size&&o.module)modules.add(o.module);
  const sections:string[]=[];
  if(modules.has('retail')||modules.has('restaurant'))sections.push(o.fulfillment?.method==='pickup'?'🛍️ *Ambil Sendiri*\nPesanan disiapkan untuk diambil sendiri. Admin akan menghubungi Kakak mengenai lokasi dan waktu pengambilan.':o.fulfillment?.method==='cod'?'🚚 *Ongkir Bayar Di Tempat*\nAlamat pengiriman sudah dicatat. Ongkir dibayar saat barang diterima dan tidak termasuk pembayaran invoice produk.':o.fulfillment?.method==='delivery'?'📦 *Informasi Pengiriman*\nAlamat pengiriman sudah dicatat. Admin akan memproses pengiriman dan mengirimkan informasi resi jika tersedia.':'📦 *Informasi Pengiriman*\nAdmin akan menghubungi Kakak untuk melengkapi alamat pengiriman.');
  if(modules.has('digital'))sections.push('📲 *Pengiriman Produk Digital*\nProduk digital Kakak akan dikirimkan melalui chat WhatsApp ini. Mohon ditunggu ya, Kak.');
  if([...modules].some(m=>m!=='retail'&&m!=='restaurant'&&m!=='digital'))sections.push('Admin akan menghubungi Kakak untuk informasi proses pesanan selanjutnya.');
  return [base,...sections].join('\n\n');
 }
 if(status==='processing')return 'Halo, '+salutation+'! Pesanan *'+code+'* sedang diproses oleh tim kami. Kami akan memberi kabar setelah pesanan selesai.';
 return 'Kabar baik, '+salutation+'! Pesanan *'+code+'* telah ditandai selesai oleh admin. Terima kasih telah berbelanja. Jika membutuhkan bantuan, silakan hubungi admin.';
}
export function canAutoRetryOrder(order:Order,now=Date.now()){
 if(!order.invoice||!isNoticeStatus(order.status))return false;
 const n=order.notifications?.[order.status];
 return !!n&&n.state==='not_sent'&&(n.reason===undefined||n.reason==='offline')&&(n.autoRetries??0)<2&&now-n.at>=60_000;
}
export async function notifyOrder(db:DB,id:string,status:NotifyStatus,send:NoticeSender,auto=false):Promise<Order>{
 const k=key('order',id);
 const claimed=await db.transaction(async tx=>{
  const order=await tx.get<Order>(k);if(!order)return fail(404,'Order not found');
  if(!order.invoice||order.status!==status||order.notifications?.[status]?.state!=='not_sent'||(auto&&!canAutoRetryOrder(order)))return {order};
   const autoRetries=(order.notifications?.[status]?.autoRetries??0)+(auto?1:0),retryCount=autoRetries?{autoRetries}:{};
  const customer=await tx.get<Customer>(key('customer',order.customerId));
  const candidate=customerJid(order.customerId,customer);
  if(!candidate){
   order.notifications={...order.notifications,[status]:{state:'not_sent',at:Date.now(),reason:'recipient_unavailable',...retryCount}};
   await tx.put(k,order);return {order};
  }
  order.notifications={...order.notifications,[status]:{state:'sending',at:Date.now(),...retryCount}};
  await tx.put(k,order);return {order,jid:candidate,text:noticeText(order,status,customer?.name)};
 });
 if(!claimed.jid||!claimed.text)return claimed.order;
 let outcome:Awaited<ReturnType<NoticeSender>>;
 try{outcome=await send(claimed.jid,claimed.text)}catch{outcome={state:'unknown'}}
 // No automatic retry of uncertain sends (including a runtime restart in 'sending').
 const saved=await db.transaction(async tx=>{
  const current=await tx.get<Order>(k);if(!current)return fail(404,'Order not found');
  if(current.notifications?.[status]?.state!=='sending')return current;
  const autoRetries=current.notifications[status]?.autoRetries;
   current.notifications={...current.notifications,[status]:{...outcome,at:Date.now(),...(autoRetries?{autoRetries}:{})}};
  await tx.put(k,current);return current;
 });
 if(outcome.state!=='not_sent')await recordCrmOutgoing(db,saved.customerId,'order',claimed.text,outcome.state);
 return saved;
}


function customerJid(id:string,customer?:Customer){
 const jid=customer?.jid;
 if(typeof jid!=='string'||!(/^[0-9]{5,25}(?::[0-9]+)?@(?:s\.whatsapp\.net|lid)$/.test(jid)))return;
 if(id.startsWith('lid-'))return jid.endsWith('@lid')&&jid.split('@')[0].split(':')[0]===id.slice(4)?jid:undefined;
 if(id.startsWith('pn-')&&customer?.phone===id.slice(3)&&(!jid.endsWith('@s.whatsapp.net')||jid.split('@')[0].split(':')[0]===customer.phone))return jid;
}
function validateHandoffSettings(v:Record<string,unknown>):HandoffSettings{
 const phone=typeof v.adminPhone==='string'?v.adminPhone.trim().replace(/^\+/,''):'';
 if(['onInquiry','pauseOnInquiry'].some(k=>v[k]!==undefined&&typeof v[k]!=='boolean'))return fail(400,'Pengaturan minat tidak valid.');
 if(typeof v.enabled!=='boolean'||(phone!==''&&!validPhone(phone))||(v.enabled&&!validPhone(phone))||['onFallback','onOrder','onPayment','pauseOnOrder','pauseOnPayment'].some(k=>typeof v[k]!=='boolean'))return fail(400,'Masukkan nomor admin internasional (contoh 628xxx), dan pengaturan pemicu yang valid.');
 return {enabled:v.enabled,adminPhone:phone,onFallback:v.onFallback as boolean,onOrder:v.onOrder as boolean,onPayment:v.onPayment as boolean,pauseOnOrder:v.pauseOnOrder as boolean,pauseOnPayment:v.pauseOnPayment as boolean,onInquiry:v.onInquiry!==false,pauseOnInquiry:v.pauseOnInquiry!==false};
}
export async function openHandoff(tx:DurableObjectTransaction,customerId:string,reason:HandoffReason,order?:Order,inquiry?:Inquiry,shippingId?:string){
 const settings=await tx.get<HandoffSettings>('ec:handoff-settings')??defaultHandoff;
 const active=settings.enabled&&validPhone(settings.adminPhone);
 // Fallback always opens a paused admin request; notification settings only govern alerts.
 if(reason==='order'&&(!active||!settings.onOrder)||reason==='payment'&&(!active||!settings.onPayment))return undefined;
 // The notification recipient may also be a customer. The transport guards against sending to the linked bot itself.
 const k=key('handoff',customerId),old=await tx.get<Handoff>(k);
 const paused=reason==='manual'||(reason==='inquiry'&&settings.pauseOnInquiry!==false)||reason==='fallback'||(reason==='order'&&settings.pauseOnOrder)||(reason==='payment'&&settings.pauseOnPayment)||!!(old&&old.paused!==false);
 const id=shippingId?'shipping:'+shippingId:inquiry?reason+':'+inquiry.id:order?reason+':'+order.id:reason;
 const alerts=old?.alerts??[];
 if(old&&alerts.some(a=>a.id===id))return old;
 if(old&&!active&&reason==='manual')return old;
 const alert:HandoffAlert|undefined=active&&(reason!=='fallback'||settings.onFallback)&&(reason!=='inquiry'||settings.onInquiry!==false)?{id,reason,...(inquiry?{inquiryId:inquiry.id,productName:inquiry.productName}:{}),invoiceCode:order?.invoice?.code,total:order?.total,state:'queued',at:Date.now()}:undefined;
 const next:Handoff={customerId,requestedAt:old?.requestedAt??Date.now(),updatedAt:Date.now(),paused,status:old?.status??'waiting',reason,alerts:alert?[...alerts,alert].slice(-8):alerts};
 await tx.put(k,next);return next;
}
export async function saveInquiry(tx:DurableObjectTransaction,customerId:string,p:Product,cfg:BusinessSettings){
 if(isDirectModule(productModule(p))||!visibleProduct(p,cfg)||!productAvailable(p))return fail(409,'Penawaran tidak tersedia.');
 if(!(await tx.get<Customer>(key('customer',customerId))))return fail(404,'Pelanggan tidak ditemukan.');
 const index=key('inquiry-open',customerId+':'+p.id),priorId=await tx.get<string>(index),prior=priorId?await tx.get<Inquiry>(key('inquiry',priorId)):undefined;
 if(prior&&prior.status!=='closed'){if(!await openHandoff(tx,customerId,'inquiry',undefined,prior))return fail(409,'Nomor admin tidak dapat membuat minat.');return prior}
 const now=Date.now(),row:Inquiry={id:productModule(p)+'-'+crypto.randomUUID(),module:productModule(p),customerId,productId:p.id,productName:p.name,status:'new',createdAt:now,updatedAt:now};
 await tx.put(key('inquiry',row.id),row);await tx.put(index,row.id);await promoteCrmInTransaction(tx,customerId,'negotiation');if(!await openHandoff(tx,customerId,'inquiry',undefined,row))return fail(409,'Nomor admin tidak dapat membuat minat.');return row;
}
export async function requestHandoff(db:DB,customerId:string,reason:HandoffReason){return db.transaction(tx=>openHandoff(tx,customerId,reason))}
const handoffLabels:Record<HandoffReason,string>={manual:'Pelanggan meminta admin',fallback:'Chatbot belum memahami pertanyaan',order:'Pesanan baru',payment:'Laporan pembayaran pelanggan',inquiry:'Minat / konsultasi produk',shipping:'Permintaan cek ongkir — buka Invoice & Pesanan'};
export function canAutoRetryHandoff(a:HandoffAlert,now=Date.now()){
 return a.state==='queued'||(a.state==='not_sent'&&a.failureReason==='offline'&&(a.autoRetries??0)<2&&now-a.at>=60_000);
}
export async function notifyHandoff(db:DB,customerId:string,send:NoticeSender,retry:boolean|'auto'=false){
 const k=key('handoff',customerId);
 // Only explicit manual retry or definitely-unsent offline recovery. No uncertain retries.
 for(let i=0;i<3;i++){
  const claim=await db.transaction(async tx=>{
   const h=await tx.get<Handoff>(k);const cfg=await tx.get<HandoffSettings>('ec:handoff-settings')??defaultHandoff;
   if(!h||!cfg.enabled||!validPhone(cfg.adminPhone))return undefined;
   const a=h.alerts?.find(a=>retry==='auto'?canAutoRetryHandoff(a):a.state==='queued'||(retry===true&&a.state==='not_sent'));if(!a)return undefined;
   if(retry==='auto'&&a.state==='not_sent')a.autoRetries=(a.autoRetries??0)+1;
   a.state='sending';a.at=Date.now();await tx.put(k,h);
   const customer=await tx.get<Customer>(key('customer',customerId));
   const phone=customer?.phone&&validPhone(customer.phone)?customer.phone:undefined;
   const identity=(customer?.name?.trim()?customer.name.trim()+' — ':'')+(phone?'+'+phone:customerId);
   return {id:a.id,attemptAt:a.at,admin:cfg.adminPhone,text:'*🔔 PERMINTAAN ADMIN*\n\n👤 Pelanggan: '+identity+'\n📋 Keperluan: '+handoffLabels[a.reason]+(a.invoiceCode?'\nInvoice: '+a.invoiceCode:'')+(a.productName?'\nProduk: '+a.productName:'')+(typeof a.total==='number'?'\nTotal: Rp'+a.total.toLocaleString('id-ID'):'')+'\n\n'+(h.status==='handling'?'Status: Ditangani Admin':'⏳ Status: Menunggu Admin')+'\n'+(h.paused!==false?'⏸️ Chatbot dijeda sementara.':'Chatbot masih aktif.')+(phone?'\n\nHubungi pelanggan: https://wa.me/'+phone:'')+'\nBuka antrean Admin di dashboard.'};
  });
  if(!claim)return;
  let result:Awaited<ReturnType<NoticeSender>>;try{result=await send(claim.admin+'@s.whatsapp.net',claim.text)}catch{result={state:'unknown'}}
  await db.transaction(async tx=>{const h=await tx.get<Handoff>(k),a=h?.alerts?.find(a=>a.id===claim.id);if(!h||a?.state!=='sending'||a.at!==claim.attemptAt)return;a.state=result.state;a.at=Date.now();if(result.state==='not_sent')a.failureReason=result.reason;else delete a.failureReason;if(result.state==='submitted')a.messageId=result.messageId;await tx.put(k,h)});
  // Do not spin when no connection or outcome uncertain.
  if(result.state!=='submitted')return;
 }
}

// Bounded rotating scan on reconnect and existing watchdog. Never retry uncertain sends.
// Cursors are operational metadata outside the business backup namespace.
export async function recoverHandoffAlerts(db:DB,send:NoticeSender,isOnline:()=>boolean,now=Date.now()){
 const settings=await db.get<HandoffSettings>('ec:handoff-settings')??defaultHandoff;
 if(!settings.enabled||!validPhone(settings.adminPhone)||!isOnline())return 0;
 const cursorKey='wa-recovery:handoff-cursor',cursor=await db.get<string>(cursorKey);
 const rows=await db.list<Handoff>({prefix:'ec:handoff:',limit:50,...(cursor?{startAfter:cursor}:{})});let recovered=0,visited=0,last='';
 for(const [k,h] of rows){
  if(!isOnline()||recovered>=5)break;
  visited++;last=k;
  if(!h.alerts?.some(a=>canAutoRetryHandoff(a,now)))continue;
  recovered++;await notifyHandoff(db,h.customerId,send,'auto');
 }
 if(visited||!rows.size){const next=visited===rows.size&&rows.size<50?'':last;if(next!==(cursor??''))await db.put(cursorKey,next);}
 return recovered;
}

export async function recoverOrderNotices(db:DB,retry:(id:string,status:NotifyStatus)=>Promise<unknown>,isOnline:()=>boolean,now=Date.now()){
 if(!isOnline())return 0;
 const cursorKey='wa-recovery:order-cursor',cursor=await db.get<string>(cursorKey);
 const ids=await db.list<string>({prefix:'ec:invoice-list:',limit:30,...(cursor?{startAfter:cursor}:{})});let recovered=0,visited=0,last='';
 for(const [k,id] of ids){
  if(!isOnline()||recovered>=3)break;
  visited++;last=k;
  const order=await db.get<Order>(key('order',id));
  if(!order||!isNoticeStatus(order.status)||!canAutoRetryOrder(order,now))continue;
  recovered++;await retry(order.id,order.status);
 }
 if(visited||!ids.size){const next=visited===ids.size&&ids.size<30?'':last;if(next!==(cursor??''))await db.put(cursorKey,next);}
 return recovered;
}

// Existing invoices without an explicit deadline never expire. A customer's report
// of payment wins if committed before expiry. Stock and cancellation are atomic.
export async function expireInvoice(db:DB,id:string,now=Date.now()){
 return db.transaction(async tx=>{
  const k=key('order',id),o=await tx.get<Order>(k);
  if(!o?.invoice||o.status!=='pending'||o.invoice.claimedAt!==undefined||!Number.isSafeInteger(o.invoice.expiresAt)||o.invoice.expiresAt!>now)return false;
  const totals=new Map<string,number>();
  for(const line of o.items){
   if(line.stockReserved===false)continue;
   if(!integer(line.quantity,1,100))return false;
   totals.set(line.productId,(totals.get(line.productId)??0)+line.quantity);
  }
  for(const [id,qty] of totals){const p=await tx.get<Product>(key('product',id));if(!p||!integer(p.stock,0,Number.MAX_SAFE_INTEGER-qty))return false;}
  for(const [id,qty] of totals){const pk=key('product',id),p=(await tx.get<Product>(pk))!;await tx.put(pk,{...p,stock:p.stock+qty,updatedAt:now});}
  await tx.put(k,{...o,status:'cancelled',updatedAt:now,invoice:{...o.invoice,expiredAt:now}});
  return true;
 });
}
export async function expireInvoicePage(db:DB,now=Date.now()){
 const ck='wa-recovery:expiry-cursor',cursor=await db.get<string>(ck);
 const rows=await db.list<string>({prefix:'ec:invoice-list:',limit:30,...(cursor?{startAfter:cursor}:{})});let count=0,last='';
 for(const [k,id] of rows){last=k;const o=await db.get<Order>(key('order',id));if(o?.status==='pending'&&o.invoice?.claimedAt===undefined&&Number.isSafeInteger(o.invoice?.expiresAt)&&o.invoice!.expiresAt!<=now&&await expireInvoice(db,id,now))count++;}
 const next=rows.size===30?last:'';if(next!==(cursor??''))await db.put(ck,next);return count;
}
