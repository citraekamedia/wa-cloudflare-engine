import {boundedText,BodyLimitError} from './request-security.ts';
import {Buffer} from 'node:buffer';
import {validateImage,type ProductImage} from './product-media.ts';
import {isModule,defaultBusiness,type BusinessSettings} from './business-modules.ts';
import {validateProduct,validateItems,validatePayment,type DB,type Order,type Handoff,type Bot} from './commerce.ts';
import {CRM_STAGES} from './crm.ts';
const MAX_BYTES=8*1024*1024,MAX_ROWS=2000;
type Row=[string,unknown];
const json=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
const allowed=(k:string)=>k.startsWith('msg:')||k==='outgoing:v1'||(k.startsWith('ec:')&&!k.startsWith('ec:maintenance:')&&!['ec:ai-budget','ec:media-budget','ec:fu-quota'].includes(k));
// Never transfer/replay consent or legacy text memory to another installation.
const aiPrivate=(k:string)=>k.startsWith('ec:ai-consent:')||k.startsWith('ec:ai-memory:');
const exportable=(k:string)=>allowed(k)&&k!=='ec:fu-queue'&&!aiPrivate(k);
async function snapshot(db:DB|DurableObjectTransaction){
 const rows:Row[]=[];
 for(const prefix of ['ec:','msg:','outgoing:v1']){
  let cursor:string|undefined;
  for(;;){
   const page=await db.list<unknown>({prefix,limit:50,...(cursor?{startAfter:cursor}:{})});
   for(const [k,v] of page){cursor=k;if(allowed(k)){rows.push([k,v]);if(rows.length>MAX_ROWS)throw Error('Data melebihi batas 2000 entri; tidak ada perubahan.');}}
   if(page.size<50)break;
  }
 }
 return rows;
}
function encode(rows:Row[]):Row[]{
 return rows.filter(([k])=>exportable(k)).map(([k,v])=>{
  if(k.startsWith('ec:image:')){const i=v as ProductImage;return [k,{image:Buffer.from(i.bytes).toString('base64'),thumbnail:Buffer.from(i.thumbnail).toString('base64')}]}
  return [k,v];
 });
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const natural=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const identifier=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(v);
function validateCoreRow(k:string,v:unknown){
 if(k.startsWith('ec:product:')){
  if(!record(v)||!identifier(v.id)||k!=='ec:product:'+v.id||!natural(v.updatedAt)||typeof v.active!=='boolean')throw Error('Identitas produk backup tidak valid.');
  validateProduct(v,v.id);
 }
 if(k==='ec:payment'){if(!record(v))throw Error('Pengaturan pembayaran backup tidak valid.');validatePayment(v);}
 if(k.startsWith('ec:customer:')){
  if(!record(v)||!identifier(v.id)||k!=='ec:customer:'+v.id||typeof v.name!=='string'||!natural(v.updatedAt))throw Error('Kontak backup tidak valid.');
  if(v.crm!==undefined&&(!record(v.crm)||!CRM_STAGES.includes(v.crm.stage as typeof CRM_STAGES[number])||!Array.isArray(v.crm.tags)||v.crm.tags.some(t=>typeof t!=='string')||typeof v.crm.notes!=='string'||typeof v.crm.stageLocked!=='boolean'))throw Error('CRM backup tidak valid.');
 }
 if(k.startsWith('ec:cart:')){
  if(!record(v)||!identifier(v.customerId)||!natural(v.updatedAt))throw Error('Keranjang backup tidak valid.');
  validateItems(v.items);
 }
 if(k.startsWith('ec:order:')){
  if(!record(v)||!identifier(v.id)||!identifier(v.customerId)||!natural(v.total)||!natural(v.createdAt)||!natural(v.updatedAt)||!Array.isArray(v.items)||v.currency!=='IDR')throw Error('Pesanan backup tidak valid.');
  validateItems(v.items);
  let total=0;
  for(const line of v.items){
   if(!record(line)||typeof line.name!=='string'||!natural(line.unitPrice)||!natural(line.subtotal)||line.subtotal!==line.unitPrice*Number(line.quantity)||(line.stockReserved!==undefined&&line.stockReserved!==false))throw Error('Rincian pesanan backup tidak valid.');
   total+=line.subtotal;
  }
  if(total!==v.total)throw Error('Total pesanan backup tidak cocok.');
  if(v.invoice!==undefined){
   if(!record(v.invoice)||typeof v.invoice.code!=='string'||!/^INV-(?:[0-9]{8}|[a-f0-9]{16})$/i.test(v.invoice.code)||!record(v.invoice.payment)||typeof v.invoice.storeName!=='string')throw Error('Invoice backup tidak valid.');
   validatePayment(v.invoice.payment);
  }
 }
}
function decode(rows:unknown):Row[]{
 if(!Array.isArray(rows)||rows.length>MAX_ROWS)throw Error('Format atau jumlah entri backup tidak valid.');
 const seen=new Set<string>(),out:Row[]=[];
 for(const item of rows){
  if(!Array.isArray(item)||item.length!==2||typeof item[0]!=='string'||item[0].length>450||(!exportable(item[0])&&!aiPrivate(item[0]))||seen.has(item[0]))throw Error('Kunci backup tidak valid atau duplikat.');
  const k=item[0];let v:unknown=item[1];seen.add(k);
  if(v===null||v===undefined)throw Error('Nilai backup tidak valid.');
  // Legacy plaintext backups may include these rows. Ignore them; never restore consent.
  if(aiPrivate(k))continue;
  validateCoreRow(k,v);
  if(k.startsWith('ec:image:')){v=validateImage(v);if(!v)throw Error('Foto backup tidak valid.');}
  if(k.startsWith('ec:order:')){
   const o=v as Order;if(typeof o!=='object'||!o.id||k!=='ec:order:'+o.id||!Array.isArray(o.items)||!Number.isSafeInteger(o.total)||!['pending','confirmed','processing','fulfilled','cancelled'].includes(o.status))throw Error('Pesanan backup tidak valid.');
   // Restored historical invoices require deliberate admin review, never auto-expiry.
   if(o.invoice)delete o.invoice.expiresAt;
   // Never schedule a notification from restored history.
   if(o.notifications)for(const n of Object.values(o.notifications)){if(n&&(n.state==='sending'||n.state==='not_sent'))n.state='unknown'}
  }
  if(k.startsWith('ec:handoff:')){
   const h=v as Handoff;if(typeof h!=='object'||!h.customerId)throw Error('Handoff backup tidak valid.');
   if(h.alerts)for(const n of h.alerts)if(['queued','sending','not_sent'].includes(n.state))n.state='unknown';
  }
  if(k==='ec:bot'){const b=v as Bot;if(typeof b!=='object'||typeof b.welcome!=='string')throw Error('Pengaturan bot tidak valid.');v={...b,enabled:false,aiEnabled:false,aiMemory:false}}
  if(k==='ec:fu-settings'){if(typeof v!=='object'||Array.isArray(v))throw Error('Pengaturan follow-up tidak valid.');v={...v,enabled:false}}
  if(k==='ec:business-module'){
   const cfg=v as BusinessSettings;if(typeof cfg!=='object'||!isModule(cfg.activeModule)||!Number.isSafeInteger(cfg.revision)||cfg.revision<0)throw Error('Konfigurasi katalog backup tidak valid.');v={...cfg,unified:true};
  }
  if(k==='ec:invoice-sequence'&&(!Number.isSafeInteger(v)||Number(v)<0||Number(v)>99999999))throw Error('Nomor invoice tidak valid.');
  out.push([k,v]);
 }
 return out;
}
// Checksum detects corruption, not authenticity: a third party can recompute it.
async function checksum(value:unknown){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
}
async function inspectBackup(backup:any){
 if(backup?.format!=='wa-sales-business'||![1,2].includes(backup.version))throw Error('Format backup tidak didukung');
 if(backup.version===2){
  if(typeof backup.checksum!=='string'||!/^[a-f0-9]{64}$/.test(backup.checksum)||backup.checksum!==await checksum({format:backup.format,version:backup.version,createdAt:backup.createdAt,rows:backup.rows}))throw Error('Checksum backup tidak cocok.');
 }
 const rows=decode(backup.rows);
 const records=new Map(rows);
 // Only hard relationships with unambiguous semantics. Historical order lines
 // may reference deleted products; do not reject those legitimate archives.
 for(const [k,v] of rows){
  if(k.startsWith('ec:invoice-code:')){const o=records.get('ec:order:'+String(v)) as Order|undefined;if(typeof v!=='string'||!o?.invoice||k!=='ec:invoice-code:'+o.invoice.code)throw Error('Relasi kode invoice backup tidak valid.');}
  if(k.startsWith('ec:latest-invoice:')){const o=records.get('ec:order:'+String(v)) as Order|undefined;if(typeof v!=='string'||!o?.invoice||k!=='ec:latest-invoice:'+o.customerId)throw Error('Relasi invoice pelanggan backup tidak valid.');}
  if(k.startsWith('ec:invoice-list:')){const o=records.get('ec:order:'+String(v)) as Order|undefined;if(typeof v!=='string'||!o?.invoice)throw Error('Indeks invoice backup tidak valid.');}
 }
 const counts={products:0,contacts:0,orders:0,images:0,messages:0};
 for(const [key] of rows){
  if(key.startsWith('ec:product:'))counts.products++;
  if(key.startsWith('ec:customer:'))counts.contacts++;
  if(key.startsWith('ec:order:'))counts.orders++;
  if(key.startsWith('ec:image:'))counts.images++;
  if(key.startsWith('msg:'))counts.messages++;
 }
 return {rows,summary:{version:backup.version,createdAt:typeof backup.createdAt==='number'&&Number.isFinite(backup.createdAt)?backup.createdAt:null,count:rows.length,counts,integrity:backup.version===2?'verified':'legacy_unverified'}};
}
export async function dataManagement(req:Request,db:DB){
 const path=new URL(req.url).pathname;
 try{
  if(path==='/api/v1/data/backup'&&req.method==='GET'){
   const rows=await db.transaction(tx=>snapshot(tx));
   const content={format:'wa-sales-business',version:2,createdAt:Date.now(),rows:encode(rows)};
   const body=JSON.stringify({...content,checksum:await checksum(content)});
   if(new TextEncoder().encode(body).length>MAX_BYTES)return json({error:'Backup melebihi 8 MB; gunakan export kontak.'},413);
   return new Response(body,{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  }
  if(req.method!=='POST'||!['/api/v1/data/restore','/api/v1/data/reset','/api/v1/data/preview'].includes(path))return json({error:'Not found'},404);
  const text=await boundedText(req,MAX_BYTES+1024);
  const payload=JSON.parse(text),restore=path.endsWith('/restore');
  if(path.endsWith('/preview'))return json({ok:true,...(await inspectBackup(payload.backup)).summary});
  if(payload?.confirm!==(restore?'RESTORE DATA':'RESET TOTAL'))return json({error:'Konfirmasi tidak sesuai'},400);
  const incoming=restore?(await inspectBackup(payload.backup)).rows:[];
  const count=await db.transaction(async tx=>{
   if(await tx.get<boolean>('enabled'))throw Error('Disconnect WhatsApp sebelum mengubah data bisnis.');
   const rows=await snapshot(tx);
   const sequence=await tx.get<number>('ec:invoice-sequence')??0;
   for(const [k] of rows)await tx.delete(k);
   for(const [k,v] of incoming)await tx.put(k,v);
   // Keep monotonic invoice numbering across reset/restore.
   const restored=await tx.get<number>('ec:invoice-sequence')??0;
   await tx.put('ec:invoice-sequence',Math.max(sequence,restored));
   await tx.put('ec:fu-queue',[]);
   const business=await tx.get<BusinessSettings>('ec:business-module')??defaultBusiness;
   await tx.put('ec:business-module',{...business,unified:true});
   // Mark historical one-time cleanup as retired to prevent deletion after restore.
   await tx.put('ec:maintenance:clear-test-invoices-20261230',{status:'retired',at:Date.now()});
   return restore?incoming.length:rows.length;
  });
  return json({ok:true,count,restored:restore});
 }catch(e){return json({error:e instanceof Error?e.message:'Operasi data gagal'},e instanceof BodyLimitError?413:400)}
}
