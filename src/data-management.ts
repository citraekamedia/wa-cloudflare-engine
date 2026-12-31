import {Buffer} from 'node:buffer';
import {validateImage,type ProductImage} from './product-media.ts';
import {isModule,defaultBusiness,type BusinessSettings} from './business-modules.ts';
import type {DB,Order,Handoff,Bot} from './commerce.ts';
const MAX_BYTES=8*1024*1024,MAX_ROWS=2000;
type Row=[string,unknown];
const json=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
const allowed=(k:string)=>k.startsWith('msg:')||k==='outgoing:v1'||(k.startsWith('ec:')&&!k.startsWith('ec:maintenance:')&&!['ec:ai-budget','ec:media-budget','ec:fu-quota'].includes(k));
const exportable=(k:string)=>allowed(k)&&k!=='ec:fu-queue';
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
function decode(rows:unknown):Row[]{
 if(!Array.isArray(rows)||rows.length>MAX_ROWS)throw Error('Format atau jumlah entri backup tidak valid.');
 const seen=new Set<string>(),out:Row[]=[];
 for(const item of rows){
  if(!Array.isArray(item)||item.length!==2||typeof item[0]!=='string'||item[0].length>450||!exportable(item[0])||seen.has(item[0]))throw Error('Kunci backup tidak valid atau duplikat.');
  const k=item[0];let v:unknown=item[1];seen.add(k);
  if(v===null||v===undefined)throw Error('Nilai backup tidak valid.');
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
  if(k==='ec:bot'){const b=v as Bot;if(typeof b!=='object'||typeof b.welcome!=='string')throw Error('Pengaturan bot tidak valid.');v={...b,enabled:false}}
  if(k==='ec:fu-settings'){if(typeof v!=='object'||Array.isArray(v))throw Error('Pengaturan follow-up tidak valid.');v={...v,enabled:false}}
  if(k==='ec:business-module'){
   const cfg=v as BusinessSettings;if(typeof cfg!=='object'||!isModule(cfg.activeModule)||!Number.isSafeInteger(cfg.revision)||cfg.revision<0)throw Error('Konfigurasi katalog backup tidak valid.');v={...cfg,unified:true};
  }
  if(k==='ec:invoice-sequence'&&(!Number.isSafeInteger(v)||Number(v)<0||Number(v)>99999999))throw Error('Nomor invoice tidak valid.');
  out.push([k,v]);
 }
 return out;
}
export async function dataManagement(req:Request,db:DB){
 const path=new URL(req.url).pathname;
 try{
  if(path==='/api/v1/data/backup'&&req.method==='GET'){
   const rows=await db.transaction(tx=>snapshot(tx));
   const body=JSON.stringify({format:'wa-sales-business',version:1,createdAt:Date.now(),rows:encode(rows)});
   if(new TextEncoder().encode(body).length>MAX_BYTES)return json({error:'Backup melebihi 8 MB; gunakan export kontak.'},413);
   return new Response(body,{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  }
  if(req.method!=='POST'||!['/api/v1/data/restore','/api/v1/data/reset'].includes(path))return json({error:'Not found'},404);
  if(Number(req.headers.get('Content-Length'))>MAX_BYTES+1024)return json({error:'File terlalu besar'},413);
  const text=await req.text();if(new TextEncoder().encode(text).length>MAX_BYTES+1024)return json({error:'File terlalu besar'},413);
  const payload=JSON.parse(text),restore=path.endsWith('/restore');
  if(payload?.confirm!==(restore?'RESTORE DATA':'RESET TOTAL'))return json({error:'Konfirmasi tidak sesuai'},400);
  if(restore&&(payload.backup?.format!=='wa-sales-business'||payload.backup?.version!==1))return json({error:'Format backup tidak didukung'},400);
  const incoming=restore?decode(payload.backup.rows):[];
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
 }catch(e){return json({error:e instanceof Error?e.message:'Operasi data gagal'},400)}
}
