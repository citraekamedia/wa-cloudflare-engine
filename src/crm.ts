// Additive CRM on existing customer, inbox and order keys; no migration,
// contact merge, bulk send or new scheduled work.
import type {DB,Incoming,Order} from './commerce.ts';
import {validPhone} from './policy.ts';
import {normalizeLid,pnFromJid} from './stability.ts';
export const CRM_STAGES=['prospect','interested','negotiation','closing','customer'] as const;
export type CrmStage=typeof CRM_STAGES[number];
export type CrmMeta={stage:CrmStage;tags:string[];notes:string;stageLocked:boolean;nameState?:'requested'|'skipped'|'provided';updatedAt?:number};
export type Customer={id:string;name:string;phone?:string;jid?:string;lid?:string;updatedAt:number;firstSeenAt?:number;crm?:CrmMeta;crmHidden?:boolean};
export type CrmSettings={askName:boolean;autoStage:boolean;saveOutgoing:boolean;namePrompt:string};
export const defaultCrmSettings:CrmSettings={askName:true,autoStage:true,saveOutgoing:false,namePrompt:'Boleh tahu nama Kakak agar kami dapat menyapa dengan lebih baik?'};
type Store=DurableObjectStorage|DurableObjectTransaction;
const CK='ec:customer:',SK='ec:crm-settings',OP='ec:crm-out:';
const key=(id:string)=>CK+id;
const norm=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('id-ID').trim();
const isStage=(s:unknown):s is CrmStage=>CRM_STAGES.includes(s as CrmStage);
const privateJid=(jid:unknown):jid is string=>typeof jid==='string'&&/^[0-9]{5,25}(?::[0-9]+)?@(?:s\.whatsapp\.net|lid)$/.test(jid);
const validId=(s:unknown):s is string=>typeof s==='string'&&/^(?:pn|lid)-[a-zA-Z0-9_-]{1,76}$/.test(s);
const clean=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v);
const line=(v:unknown,max:number)=>clean(v,max)&&!/[\r\n\t]/.test(v as string);
class CrmError extends Error{readonly status:number;constructor(status:number,message:string){super(message);this.status=status}}
const fail=(status:number,message:string):never=>{throw new CrmError(status,message)};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export const crmMeta=(row:Customer):CrmMeta=>({stage:isStage(row.crm?.stage)?row.crm.stage:'prospect',tags:row.crm?.tags??[],notes:row.crm?.notes??'',stageLocked:row.crm?.stageLocked===true,...(row.crm?.nameState?{nameState:row.crm.nameState}:{}),...(row.crm?.updatedAt?{updatedAt:row.crm.updatedAt}:{})});
export const crmView=(row:Customer)=>({...row,crm:crmMeta(row),firstSeenAt:row.firstSeenAt??null});
// CRM removal is deliberately non-cascading: preserve the recipient identity
// used by invoices, handoff and existing follow-up consent.
function clearCrmProfile(row:Customer,hide=false):Customer{
 const next:Customer={...row,name:'',crm:{stage:'prospect',tags:[],notes:'',stageLocked:false,updatedAt:Date.now()}};
 if(hide)next.crmHidden=true;else delete next.crmHidden;
 return next;
}
export async function crmSettings(db:Store){return await db.get<CrmSettings>(SK)??defaultCrmSettings}
function validateSettings(v:Record<string,unknown>):CrmSettings{
 if(typeof v.askName!=='boolean'||typeof v.autoStage!=='boolean'||typeof v.saveOutgoing!=='boolean'||!line(v.namePrompt,240)||!(v.namePrompt as string).trim())return fail(400,'Lengkapi pengaturan CRM dan pertanyaan nama (maksimal 240 karakter).');
 return {askName:v.askName,autoStage:v.autoStage,saveOutgoing:v.saveOutgoing,namePrompt:(v.namePrompt as string).trim()};
}
function validateTags(value:unknown){
 if(!Array.isArray(value)||value.length>12)return fail(400,'Maksimal 12 tag per pelanggan.');
 const unique=new Map<string,string>();
 for(const tag of value){
  if(!line(tag,32)||!(tag as string).trim()||(tag as string).includes(','))return fail(400,'Tag wajib terisi, maksimal 32 karakter.');
  const label=(tag as string).trim();if(!unique.has(norm(label)))unique.set(norm(label),label);
 }
 return [...unique.values()];
}
function updateProfile(row:Customer,v:Record<string,unknown>):Customer{
 const before=crmMeta(row),name=v.name===undefined?row.name:v.name;
 if(!line(name,120)||!clean(v.notes??before.notes,600)||!isStage(v.stage??before.stage)||(v.stageLocked!==undefined&&typeof v.stageLocked!=='boolean'))return fail(400,'Nama, catatan, atau tahap pipeline tidak valid.');
 const next:CrmMeta={...before,stage:(v.stage??before.stage) as CrmStage,stageLocked:(v.stageLocked??before.stageLocked) as boolean,
  tags:v.tags===undefined?before.tags:validateTags(v.tags),notes:((v.notes??before.notes) as string).trim()};
 const value=(name as string).trim();
 if(value!==row.name){if(value)next.nameState='provided';else delete next.nameState}
 if(value===row.name&&JSON.stringify(next)===JSON.stringify(before))return row;
 next.updatedAt=Date.now();return {...row,name:value,crm:next};
}
// Only monotonic, deterministic actions promote a stage; a locked manual
// pipeline and already-later stages are untouched. No repeated same-stage writes.
export async function promoteCrmInTransaction(tx:Store,id:string,stage:CrmStage){
 const row=await tx.get<Customer>(key(id));if(!row||row.crmHidden)return false;
 const meta=crmMeta(row);
 if(meta.stageLocked||CRM_STAGES.indexOf(meta.stage)>=CRM_STAGES.indexOf(stage)||!(await crmSettings(tx)).autoStage)return false;
 await tx.put(key(id),{...row,crm:{...meta,stage,updatedAt:Date.now()}});return true;
}
export async function promoteCrm(db:DB,id:string,stage:CrmStage){
 try{return await db.transaction(tx=>promoteCrmInTransaction(tx,id,stage))}catch{return false}
}
// Explicit names, not guesses based on user text. Existing direct commands
// and ordinary questions are not consumed while the name request is pending.
export function isNameCommand(text:string){return /^(?:NAMA(?:\s+|$))/.test(text.trim())||/^(?:nama\s+saya\s+|nama\s*:\s*|nama$|lewati[.!]?$)/i.test(text.trim())}
// Plain one-word replies are accepted only while a name is being requested.
// Do not interpret common sales commands and ordinary answers as names.
const nameWords=new Set('halo hai hi pagi siang sore malam salam katalog catalog produk kategori lanjut cari harga foto detail demo tambah pilih hapus keranjang checkout konfirmasi batal beli bayar invoice tagihan admin cs bot menu start bantuan ya iya oke ok tidak nanti sekarang mau boleh bisa ada tolong info stok ready digital retail properti dealer finance gemi test tes thanks makasih terima lewati nama'.split(' '));
export function isBareNameCandidate(text:string){
 const name=text.trim();return /^[\p{Lu}][\p{Ll}\p{M}.'’\-]{1,39}$/u.test(name)&&!nameWords.has(name.toLocaleLowerCase('id-ID'));
}
function crmShortGreeting(name:string,assistantName?:string){
 const salutation=/^kak(?:\s|$)/i.test(name)?name:'Kak '+name;
 const assistant=(assistantName??'').trim().replace(/\s+(?:assistant|asisten)(?:\s+ai)?$/i,'').replace(/\s+ai$/i,'').trim()||'saya';
 return 'Halo '+salutation+'! Ada yang bisa '+assistant+' bantu?';
}
export async function crmNameCommand(db:DB,id:string,text:string,assistantName?:string):Promise<string|undefined>{
 const input=text.trim(),explicit=isNameCommand(input),bare=!explicit&&isBareNameCandidate(input);if(!explicit&&!bare)return;const skip=/^lewati[.!]?$/i.test(input),m=/^nama(?:\s+saya)?(?:\s*:\s*|\s+)(.+)$/i.exec(input);
 if(!skip&&!m&&!bare&&!/^nama$/i.test(input))return;
 return db.transaction(async tx=>{
  const row=await tx.get<Customer>(key(id));if(!row||row.crmHidden)return;
  const meta=crmMeta(row);if(bare&&(row.name||meta.nameState!=='requested'))return;
  const settings=await crmSettings(tx);
  if(!settings.askName&&meta.nameState!=='requested')return;
  if(skip){
   if(!row.name&&meta.nameState!=='skipped')await tx.put(key(id),{...row,crm:{...meta,nameState:'skipped',updatedAt:Date.now()}});
   return 'Baik, Kak. Kita lanjut tanpa meminta nama.\n\nSilakan ketik *KATALOG* atau sampaikan kebutuhan Kakak.';
  }
  const name=bare?input:m?.[1].trim()??'';
  if(!/^[\p{L}\p{M}][\p{L}\p{M} .\u0027’\-]{1,59}$/u.test(name)||name.split(/\s+/).length>8)return 'Mohon balas dengan format berikut:\n\n*NAMA Budi*\n(ganti Budi dengan nama Kakak, maksimal 60 karakter)\n\nAtau ketik *LEWATI*.';
  if(name!==row.name||meta.nameState!=='provided')await tx.put(key(id),{...row,name,crm:{...meta,nameState:'provided',updatedAt:Date.now()}});
  return crmShortGreeting(name,assistantName);
 });
}
export const isCrmGreeting=(input:string)=>/^(?:halo|hai|hi|assalamualaikum|assalamu[’']?alaikum|selamat (?:pagi|siang|sore|malam))[.!]?$/i.test(input);
export async function crmWelcome(db:DB,id:string,welcome:string,ask=true,assistantName?:string){
 if(!ask){const row=await db.get<Customer>(key(id));return welcome.replace(/\{nama\}/gi,()=>row?.name||'Kak')}
 return db.transaction(async tx=>{
  const row=await tx.get<Customer>(key(id));
  const greeting=welcome.replace(/\{nama\}/gi,()=>row?.name||'Kak');
  if(!row||row.crmHidden)return greeting;
  if(row.name)return crmShortGreeting(row.name,assistantName);
  const meta=crmMeta(row);
  if(meta.nameState==='skipped'||meta.nameState==='provided')return greeting;
  const settings=await crmSettings(tx);if(!settings.askName)return greeting;
  // A prior prompt may have been marked requested before transport succeeded.
  // Repeat the question on a greeting until named/skipped, without another write.
  if(meta.nameState!=='requested')await tx.put(key(id),{...row,crm:{...meta,nameState:'requested',updatedAt:Date.now()}});
  return greeting+'\n\n'+settings.namePrompt+'\n\nBalas nama Kakak, contoh:\n*Budi* atau *NAMA Budi*\n\nAtau ketik *LEWATI*.';
 });
}
type Outgoing={id:string;at:number;direction:'out';actor:'bot'|'admin'|'order'|'followup';text:string;state:'submitted'|'unknown';format:'text'|'media'};
export async function recordCrmOutgoing(db:DB,id:string,actor:Outgoing['actor'],text:string,state:Outgoing['state'],format:Outgoing['format']='text'){
 // History failure must never turn a submitted WA send into a failed send.
 try{
  if(!(await crmSettings(db)).saveOutgoing)return false;
  const at=Date.now(),messageId=crypto.randomUUID(),row:Outgoing={id:messageId,at,direction:'out',actor,text:text.slice(0,2000),state,format};
  const reverse=String(9_999_999_999_999-at).padStart(13,'0');
  await db.put(OP+id+':'+reverse+':'+messageId,row);return true;
 }catch{return false}
}
const requestedLimit=(url:URL)=>Math.max(1,Math.min(50,Math.trunc(Number(url.searchParams.get('limit')??30))||30));
function checkedCursor(url:URL,prefix:string){
 const cursor=url.searchParams.get('cursor');if(cursor&&(!cursor.startsWith(prefix)||cursor.length>450))return fail(400,'Cursor tidak valid. Muat ulang daftar.');return cursor;
}
// Bounded scans: return cursor after the last inspected row, not last
// matching row, including empty filtered pages.
async function scannedPage<T,R>(db:DB,prefix:string,url:URL,match:(row:T)=>boolean,view:(row:T)=>R){
 const cursor=checkedCursor(url,prefix),rows=await db.list<T>({prefix,limit:101,...(cursor?{startAfter:cursor}:{})});
 const items:R[]=[];let visited=0,last:string|null=null;
 for(const [k,row] of rows){if(visited>=100||items.length>=requestedLimit(url))break;visited++;last=k;if(match(row))items.push(view(row))}
 return {items,nextCursor:visited<rows.size?last:null,scanned:visited};
}
async function getCustomer(db:DB,id:string){
 if(!validId(id))return fail(400,'ID pelanggan tidak valid.');
 const row=await db.get<Customer>(key(id));if(!row||row.crmHidden)return fail(404,'Pelanggan tidak ditemukan.');return row;
}
function incomingPrefixes(c:Customer){
 const jids=new Set<string>();
 if(validPhone(c.phone)&&c.id==='pn-'+c.phone)jids.add(c.phone+'@s.whatsapp.net');
 if(privateJid(c.jid))jids.add(c.jid);
 const lid=normalizeLid(c.lid)??normalizeLid(c.jid);if(lid)jids.add(lid);
 if(c.id.startsWith('lid-')&&/^lid-\d+$/.test(c.id))jids.add(c.id.slice(4)+'@lid');
 return [...jids].map(jid=>'msg:'+encodeURIComponent(jid)+':').sort();
}
function ownIncoming(row:Incoming,c:Customer){
 const pn=pnFromJid(row.jid)??row.phone;
 if(validPhone(pn))return c.id==='pn-'+pn;
 const lid=normalizeLid(row.jid)??normalizeLid(row.lid);
 return (!!lid&&(lid===normalizeLid(c.lid)||lid===normalizeLid(c.jid)||c.id==='lid-'+lid.split('@')[0]))||row.jid===c.jid;
}
async function incomingHistory(db:DB,c:Customer,url:URL){
 const prefixes=incomingPrefixes(c),cursor=url.searchParams.get('cursor');
 let i=cursor?prefixes.findIndex(p=>cursor.startsWith(p)):0;
 if(cursor&&(i<0||cursor.length>450))return fail(400,'Cursor tidak valid. Muat ulang riwayat.');
 const items:{id:string;at:number;direction:'in';text:string}[]=[];let scanned=0,nextCursor:string|null=null;
 for(;i<prefixes.length;i++){
  const prefix=prefixes[i],rows=await db.list<Incoming>({prefix,limit:101,...(cursor?.startsWith(prefix)?{startAfter:cursor}:{})});
  for(const [k,row] of rows){
   if(scanned>=100||items.length>=requestedLimit(url))return {items:items.sort((a,b)=>b.at-a.at),nextCursor,scanned};
   scanned++;nextCursor=k;
   if(ownIncoming(row,c))items.push({id:row.id,at:row.receivedAt,direction:'in',text:row.text});
  }
  if(scanned>=100||items.length>=requestedLimit(url)){
   // A full final page may have no continuation if all prefixes are exhausted.
   return {items:items.sort((a,b)=>b.at-a.at),nextCursor:i+1<prefixes.length?nextCursor:null,scanned};
  }
 }
 return {items:items.sort((a,b)=>b.at-a.at),nextCursor:null,scanned};
}
export async function crmRequest(req:Request,db:DB,readBody:(req:Request)=>Promise<Record<string,unknown>>){
 const url=new URL(req.url),[resource,id,extra]=url.pathname.slice('/api/v1/crm/'.length).split('/'),method=req.method;
 try{
  if(extra!==undefined)return fail(404,'Not found');
  if(resource==='settings'&&!id){
   if(method==='GET')return json(await crmSettings(db));
   if(method==='PUT'){const next=validateSettings(await readBody(req));const before=await crmSettings(db);if(JSON.stringify(before)!==JSON.stringify(next))await db.put(SK,next);return json(next)}
  }
  if(resource==='customers'&&!id){
   if(method==='GET'){
    const q=norm((url.searchParams.get('q')??'').slice(0,120)),stage=url.searchParams.get('stage')??'',tag=norm((url.searchParams.get('tag')??'').slice(0,32));
    if(stage&&!isStage(stage))return fail(400,'Tahap tidak valid.');
    return json(await scannedPage<Customer,ReturnType<typeof crmView>>(db,CK,url,row=>{
     const m=crmMeta(row);return !row.crmHidden&&(!stage||m.stage===stage)&&(!tag||m.tags.some(t=>norm(t)===tag))&&(!q||norm([row.name,row.phone,row.id,...m.tags].join(' ')).includes(q));
    },crmView));
   }
   if(method==='POST'){
    const v=await readBody(req),phone=typeof v.phone==='string'?v.phone.trim().replace(/^\+/,''):'';
    if(!validPhone(phone)||!line(v.name??'',120))return fail(400,'Gunakan nomor internasional, contoh 6281234567890, dan nama valid.');
    const customer=await db.transaction(async tx=>{
     const id='pn-'+phone,existing=await tx.get<Customer>(key(id));if(existing&&!existing.crmHidden)return fail(409,'Nomor sudah ada di CRM. Gunakan pencarian.');
     const row:Customer=existing?clearCrmProfile(existing):{id,phone,name:((v.name??'') as string).trim(),updatedAt:Date.now(),firstSeenAt:Date.now()};
     const next=updateProfile(row,v);await tx.put(key(id),next);return next;
    });
    return json(crmView(customer),201);
   }
  }
  if(resource==='customers'&&id){
   if(method==='GET')return json(crmView(await getCustomer(db,id)));
   if(method==='DELETE'){
    const v=await readBody(req);if(v.confirm!=='DELETE_CRM_CONTACT')return fail(400,'Konfirmasi hapus kontak diperlukan.');
    if(!validId(id))return fail(400,'ID pelanggan tidak valid.');
    await db.transaction(async tx=>{const row=await tx.get<Customer>(key(id));if(!row)return fail(404,'Pelanggan tidak ditemukan.');if(!row.crmHidden)await tx.put(key(id),clearCrmProfile(row,true))});
    return json({ok:true,id,removedFromCrm:true});
   }
   if(method==='PUT'){
    const v=await readBody(req);
    const row=await db.transaction(async tx=>{
     if(!validId(id))return fail(400,'ID pelanggan tidak valid.');
     const before=await tx.get<Customer>(key(id));if(!before||before.crmHidden)return fail(404,'Pelanggan tidak ditemukan.');
     const next=updateProfile(before,v);if(next!==before)await tx.put(key(id),next);return next;
    });return json(crmView(row));
   }
  }
  if(resource==='reset-contact'&&id&&method==='POST'){
   const v=await readBody(req);if(v.confirm!=='RESET_CRM_CONTACT')return fail(400,'Konfirmasi reset profil diperlukan.');
   if(!validId(id))return fail(400,'ID pelanggan tidak valid.');
   const row=await db.transaction(async tx=>{const before=await tx.get<Customer>(key(id));if(!before||before.crmHidden)return fail(404,'Pelanggan tidak ditemukan.');const next=clearCrmProfile(before);await tx.put(key(id),next);return next});
   return json(crmView(row));
  }
  if(resource==='history'&&id&&method==='GET'){
   const c=await getCustomer(db,id),direction=url.searchParams.get('direction')??'in';
   if(direction==='in')return json(await incomingHistory(db,c,url));
   if(direction==='out')return json(await scannedPage<Outgoing,Outgoing>(db,OP+id+':',url,()=>true,v=>v));
   return fail(400,'Arah pesan tidak valid.');
  }
  if(resource==='orders'&&id&&method==='GET'){
   await getCustomer(db,id);
   const page=await scannedPage<Order,{id:string;code?:string;status:Order['status'];total:number;createdAt:number;items:Order['items']}>(db,'ec:order:',url,row=>row.customerId===id,row=>({id:row.id,code:row.invoice?.code,status:row.status,total:row.total,createdAt:row.createdAt,items:row.items}));
   page.items.sort((a,b)=>b.createdAt-a.createdAt);return json(page);
  }
  return fail(404,'Not found');
 }catch(e){if(e instanceof CrmError)return json({error:e.message},e.status);throw e}
}
