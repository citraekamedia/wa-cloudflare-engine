// Opt-in, one-contact follow-up queue. Reuses existing Durable Object and
// watchdog cron; no broadcast, AI call, new alarm, or blind resend.
import type {DB,Bot,Handoff,Order,NoticeSender,Incoming} from './commerce.ts';
import {crmMeta,recordCrmOutgoing,type Customer} from './crm.ts';
import {validPhone} from './policy.ts';
import {normalizeLid,pnFromJid} from './stability.ts';
export const RULE_IDS=['prospect','interested','negotiation','invoice','after_sale'] as const;
export type RuleId=typeof RULE_IDS[number];
type Rule={enabled:boolean;delayMinutes:number;template:string};
export type FollowSettings={enabled:boolean;dailyLimit:number;startHour:number;endHour:number;rules:Record<RuleId,Rule>;revision:number};
type Store=DurableObjectStorage|DurableObjectTransaction;
type Consent={status:'granted'|'revoked';at:number;source:'whatsapp'|'admin';note?:string};
type State={consent:Consent;attempted:Partial<Record<RuleId,string>>;replied?:Partial<Record<RuleId,string>>;lastAttemptAt?:number};
export type Job={id:string;customerId:string;rule:RuleId|'manual';phase:string;text?:string;invoiceId?:string;revision:number;createdAt:number;dueAt:number;expiresAt:number;activityAt:number};
type Phase={rule:RuleId;phase:string;invoice?:Order};
type Ledger={day:string;attempted:number};
type History=Job & {at:number;state:'sending'|'submitted'|'unknown'|'not_sent'|'cancelled';reason?:string;messageId?:string};
const SETTINGS='ec:fu-settings',QUEUE='ec:fu-queue',QUOTA='ec:fu-quota',HISTORY='ec:fu-history:';
const stateKey=(id:string)=>'ec:fu-contact:'+id,customerKey=(id:string)=>'ec:customer:'+id;
const MIN=60_000,DAY=24*60*MIN,JAKARTA=7*60*MIN;
export const FOLLOWUP_MAX_QUEUE=100,FOLLOWUP_MAX_PER_TICK=2,FOLLOWUP_MAX_INSPECT=10;
const CONSENT_TTL=90*DAY,EXPIRY=7*DAY,COOLDOWN=DAY;
export const defaultFollowSettings:FollowSettings={enabled:false,dailyLimit:10,startHour:8,endHour:20,revision:0,rules:{
 prospect:{enabled:false,delayMinutes:1440,template:'Halo {nama}, apakah ada informasi yang masih dibutuhkan dari {toko}? Kami siap membantu.'},
 interested:{enabled:true,delayMinutes:1440,template:'Halo {nama}, apakah masih ada pertanyaan mengenai produk yang Anda lihat di {toko}? Silakan balas jika membutuhkan bantuan.'},
 negotiation:{enabled:true,delayMinutes:1440,template:'Halo {nama}, apakah ada pertanyaan sebelum melanjutkan pesanan di {toko}? Kami siap membantu jika diperlukan.'},
 invoice:{enabled:true,delayMinutes:1440,template:'Halo {nama}, invoice {invoice} masih menunggu verifikasi. Jika sudah membayar, jangan transfer ulang; silakan konfirmasi melalui chat atau hubungi admin. Jika tidak ingin melanjutkan, abaikan pesan ini.'},
 after_sale:{enabled:true,delayMinutes:2880,template:'Halo {nama}, terima kasih telah berbelanja di {toko}. Apakah pesanan {invoice} sudah sesuai kebutuhan? Silakan balas jika membutuhkan bantuan.'}
}};
const json=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
class FollowError extends Error{readonly status:number;constructor(status:number,message:string){super(message);this.status=status}}
function fail(status:number,message:string):never{throw new FollowError(status,message)}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const plain=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max&&v.trim().length>0&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v);
const validId=(id:string)=>/^(?:pn-[1-9][0-9]{7,14}|lid-[0-9]{5,25})$/.test(id);
const pad=(n:number)=>String(n).padStart(13,'0');
const historyKey=(j:Job,at:number)=>HISTORY+pad(9_999_999_999_999-at)+':'+j.id;
const getSettings=async(db:Store)=>await db.get<FollowSettings>(SETTINGS)??defaultFollowSettings;
const getQueue=async(db:Store)=>await db.get<Job[]>(QUEUE)??[];
const getState=(db:Store,id:string)=>db.get<State>(stateKey(id));
export const followDay=(now:number)=>new Date(now+JAKARTA).toISOString().slice(0,10);
const hourAt=(now:number)=>new Date(now+JAKARTA).getUTCHours();
export function isFollowWindow(cfg:FollowSettings,now:number){const hour=hourAt(now);return hour>=cfg.startHour&&hour<cfg.endHour}
export function nextFollowWindow(cfg:FollowSettings,now:number){
 if(isFollowWindow(cfg,now))return now;
 const t=new Date(now+JAKARTA),h=t.getUTCHours();
 t.setUTCHours(cfg.startHour,0,0,0);if(h>=cfg.endHour)t.setUTCDate(t.getUTCDate()+1);return t.getTime()-JAKARTA;
}
const hasConsent=(s:State|undefined,now:number)=>s?.consent.status==='granted'&&s.consent.at<=now&&now-s.consent.at<CONSENT_TTL;
const sortQueue=(q:Job[])=>q.sort((a,b)=>a.dueAt-b.dueAt||a.id.localeCompare(b.id));
const normalized=(s:string)=>s.normalize('NFKC').trim().toLocaleLowerCase('id-ID').replace(/[.!]+$/,'');
export function followCommand(text:string):'ask'|'grant'|'stop'|undefined{
 const t=normalized(text);
 if(/^(?:stop|stop\s+follow[ -]?up|stop\s+promo|stop\s+pesan|berhenti|berhenti\s+promo|berhenti\s+follow[ -]?up|berhenti\s+pengingat|jangan\s+follow[ -]?up|jangan\s+kirim\s+pengingat|unsubscribe)$/.test(t))return 'stop';
 if(/^setuju\s+follow[ -]?up$/.test(t))return 'grant';
 if(/^follow[ -]?up$/.test(t))return 'ask';
}
export const followOptOut=(text:string)=>followCommand(text)==='stop';
// Only a known customer with a verified phone and a recorded private inbound
// chat is eligible. Unresolved LIDs/manual-only contacts cannot be messaged.
function recipient(c:Customer|undefined,id:string){
 if(!c||c.crmHidden||!validPhone(c.phone)||id!=='pn-'+c.phone||typeof c.jid!=='string')return;
 if(pnFromJid(c.jid)===c.phone)return c.jid;
 if(/^\d{5,25}(?::\d+)?@lid$/.test(c.jid)&&normalizeLid(c.jid)===normalizeLid(c.lid))return c.jid;
}
async function latest(tx:Store,id:string){
 const orderId=await tx.get<string>('ec:latest-invoice:'+id),o=orderId?await tx.get<Order>('ec:order:'+orderId):undefined;
 return o?.customerId===id&&o.invoice?o:undefined;
}
async function currentPhase(tx:Store,c:Customer,id:string):Promise<Phase|undefined>{
 const order=await latest(tx,id);
 if(order?.status==='pending')return order.invoice?.claimedAt?undefined:{rule:'invoice',phase:'invoice:'+order.id,invoice:order};
 if(order&&['confirmed','processing'].includes(order.status))return;
 if(order?.status==='fulfilled')return {rule:'after_sale',phase:'after_sale:'+order.id,invoice:order};
 const stage=crmMeta(c).stage;
 if(stage==='prospect'||stage==='interested'||stage==='negotiation')return {rule:stage,phase:'stage:'+stage};
}
function validateSettings(v:Record<string,unknown>):Omit<FollowSettings,'revision'>{
 if(typeof v.enabled!=='boolean'||!integer(v.dailyLimit,1,30)||!integer(v.startHour,0,23)||!integer(v.endHour,1,24)||v.startHour>=v.endHour||!object(v.rules))return fail(400,'Pengaturan tidak valid: batas 1–30/hari dan jam mulai harus sebelum jam selesai (WIB).');
 const rules={} as Record<RuleId,Rule>;
 for(const id of RULE_IDS){const r=v.rules[id];if(!object(r)||typeof r.enabled!=='boolean'||!integer(r.delayMinutes,60,10080)||!plain(r.template,600))return fail(400,'Aturan '+id+': isi pesan maksimal 600 karakter dan jeda 60–10.080 menit.');
  const allowed=['nama','toko',...(id==='invoice'||id==='after_sale'?['invoice','total']:[])];
  // Reject ambiguous placeholders, including unmatched braces.
  const rest=r.template.replace(/\{([^{}]+)\}/g,(_,name:string)=>allowed.includes(name)?'':'{invalid}');
  if(/[{}]/.test(rest))return fail(400,'Placeholder tidak valid pada aturan '+id+'.');
  rules[id]={enabled:r.enabled,delayMinutes:r.delayMinutes,template:r.template.trim()};
 }
 return {enabled:v.enabled,dailyLimit:v.dailyLimit,startHour:v.startHour,endHour:v.endHour,rules};
}
async function removePending(tx:Store,id:string){
 const q=await getQueue(tx),next=q.filter(j=>j.customerId!==id);
 if(next.length!==q.length)await tx.put(QUEUE,next);
 return q.find(j=>j.customerId===id);
}
async function setConsent(tx:Store,id:string,status:Consent['status'],source:Consent['source'],now:number,note?:string){
 const old=await getState(tx,id);
 if(status==='granted'&&source==='admin'&&old?.consent.status==='revoked')return fail(409,'Pelanggan sudah opt-out. Hanya pesan SETUJU FOLLOWUP dari pelanggan yang dapat mengaktifkan kembali.');
 if(status==='revoked'&&old?.consent.status==='revoked'){await removePending(tx,id);return old}
 const next:State={...old,attempted:old?.attempted??{},...(status==='granted'&&source==='whatsapp'?{replied:{}}:{}),consent:{status,source,at:now,...(note?{note}:{})}};
 await tx.put(stateKey(id),next);await removePending(tx,id);return next;
}
// Run in the same transaction as inbox dedup. A crash after capture cannot
// leave an old unanswered-message job eligible or lose an explicit STOP.
export async function captureFollowupInbound(tx:Store,id:string,item:Incoming,now=item.receivedAt){
 if(followOptOut(item.text)){await setConsent(tx,id,'revoked','whatsapp',now);return false}
 const cfg=await getSettings(tx),s=await getState(tx,id);if(!s)return false;
 const pending=await removePending(tx,id);if(pending?.rule==='manual'){await tx.put(historyKey(pending,now),{...pending,at:now,state:'cancelled',reason:'customer_replied'} satisfies History);return false}
 if(pending)await tx.put(stateKey(id),{...s,replied:{...s.replied,[pending.rule]:pending.phase}});return cfg.enabled&&!!hasConsent(s,now);
}
export async function followupEnabled(db:Store){return (await getSettings(db)).enabled||(await getQueue(db)).some(j=>j.rule==='manual')}
export async function cancelFollowupMediaActivity(db:DB,id:string){
 return db.transaction(async tx=>{
  const s=await getState(tx,id);if(!s)return false;
  const pending=await removePending(tx,id);if(pending?.rule==='manual')await tx.put(historyKey(pending,Date.now()),{...pending,at:Date.now(),state:'cancelled',reason:'customer_replied'} satisfies History);else if(pending)await tx.put(stateKey(id),{...s,replied:{...s.replied,[pending.rule]:pending.phase}});return !!pending;
 });
}
type IncomingResult={handled:boolean;reply?:string;canSchedule:boolean};
// Runs after durable inbox dedup and before chatbot response. STOP is honored
// even with the bot/settings off and on a late notify event. No stale opt-in.
export async function followupIncoming(db:DB,id:string,item:Incoming,fresh:boolean,now=Date.now(),capturedEligible?:boolean):Promise<IncomingResult>{
 const command=followCommand(item.text);
 if(!command){
  const eligible=capturedEligible??await db.transaction(tx=>captureFollowupInbound(tx,id,item,now));
  return {handled:false,canSchedule:fresh&&eligible};
 }
 return db.transaction(async tx=>{
  const c=await tx.get<Customer>(customerKey(id)),cfg=await getSettings(tx),bot=await tx.get<Bot>('ec:bot');
  const answer=(text:string,canSchedule=false):IncomingResult=>({handled:true,reply:fresh&&bot?.enabled?text:undefined,canSchedule});
  if(command==='stop'){
   if(c&&capturedEligible===undefined)await setConsent(tx,id,'revoked','whatsapp',now);
   return answer('Baik, pengingat follow-up dihentikan. Anda tetap dapat menghubungi kami seperti biasa.');
  }
  if(!fresh)return {handled:true,canSchedule:false};
  if(!bot?.enabled)return answer('Fitur pengingat follow-up belum diaktifkan.');
  if(!recipient(c,id))return answer('Pengingat belum tersedia untuk identitas chat ini. Silakan hubungi admin.');
  if(command==='ask'){if(capturedEligible===undefined&&await getState(tx,id))await removePending(tx,id);return answer('Kami dapat mengirim pengingat terkait minat, pesanan, dan layanan setelah pembelian. Jika berkenan, balas SETUJU FOLLOWUP. Persetujuan berlaku 90 hari dan dapat dihentikan kapan saja dengan STOP FOLLOWUP.')}
  await setConsent(tx,id,'granted','whatsapp',now);
  return answer('Terima kasih, Kak. Pengingat follow-up diizinkan selama 90 hari. Balas STOP FOLLOWUP kapan saja untuk berhenti.',cfg.enabled);
 });
}
type ScheduleResult={job?:Job;reason?:string};
function phaseEligibility(cfg:FollowSettings,s:State|undefined,phase:Phase|undefined,now:number){
 if(!cfg.enabled)return 'disabled';
 if(!hasConsent(s,now))return 'consent_required';
 if(!phase)return 'no_eligible_phase';
 if(!cfg.rules[phase.rule].enabled)return 'rule_disabled';
 if(s?.attempted[phase.rule]===phase.phase)return 'already_attempted';
 if(s?.replied?.[phase.rule]===phase.phase)return 'customer_replied';
}
async function scheduleTx(tx:Store,id:string,now:number,expectedOrder?:string):Promise<ScheduleResult>{
 const cfg=await getSettings(tx);if(!cfg.enabled)return {reason:'disabled'};
 const s=await getState(tx,id);if(!hasConsent(s,now))return {reason:'consent_required'};
 const c=await tx.get<Customer>(customerKey(id));if(!c||!recipient(c,id))return {reason:'recipient_unavailable'};
 if(!(await tx.get<Bot>('ec:bot'))?.enabled)return {reason:'bot_disabled'};
 const h=await tx.get<Handoff>('ec:handoff:'+id);if(h&&h.paused!==false)return {reason:'handoff'};
 const phase=await currentPhase(tx,c,id);const reason=phaseEligibility(cfg,s,phase,now);if(reason||!phase)return {reason:reason??'no_eligible_phase'};
 if(expectedOrder&&(phase.rule!=='after_sale'||phase.invoice?.id!==expectedOrder))return {reason:'order_changed'};
 const q=await getQueue(tx),existing=q.find(j=>j.customerId===id);
 // Manual schedule is idempotent; new inbound removes old job first.
 if(existing?.rule==='manual')return {reason:'pending_manual'};
 if(existing&&existing.revision===cfg.revision&&existing.phase===phase.phase&&existing.expiresAt>now)return {job:existing};
 const rest=q.filter(j=>j.customerId!==id);if(rest.length>=FOLLOWUP_MAX_QUEUE)return {reason:'queue_full'};
 const dueAt=nextFollowWindow(cfg,Math.max(now+cfg.rules[phase.rule].delayMinutes*MIN,(s?.lastAttemptAt??0)+COOLDOWN));
 const job:Job={id:crypto.randomUUID(),customerId:id,rule:phase.rule,phase:phase.phase,...(phase.invoice?{invoiceId:phase.invoice.id}:{}),revision:cfg.revision,createdAt:now,dueAt,expiresAt:dueAt+EXPIRY,activityAt:c.updatedAt};
 if(s&&dueAt>=s.consent.at+CONSENT_TTL)return {reason:'consent_expires'};
 await tx.put(QUEUE,sortQueue([...rest,job]));return {job};
}
export async function scheduleFollowup(db:DB,id:string,now=Date.now(),expectedOrder?:string):Promise<ScheduleResult>{
 return db.transaction(tx=>scheduleTx(tx,id,now,expectedOrder));
}
// Existing order transaction remains independent. Remove invalid payment reminder
// and enqueue post-sale only for the latest completed invoice.
export async function followupOrderChanged(db:DB,order:Order,now=Date.now()){
 if(!order.invoice)return;
 try{await db.transaction(async tx=>{
  const cfg=await getSettings(tx);if(!cfg.enabled)return;
  const s=await getState(tx,order.customerId);if(!s)return;
  const q=await getQueue(tx),old=q.find(j=>j.customerId===order.customerId&&j.invoiceId===order.id);
  if(old&&old.rule==='invoice'&&order.status!=='pending')await tx.put(QUEUE,q.filter(j=>j.id!==old.id));
  if(order.status==='fulfilled')await scheduleTx(tx,order.customerId,now,order.id);
 })}catch{/* Follow-up cannot roll back a committed order. */}
}
function followText(rule:Rule,c:Customer,bot:Bot,phase:Phase){
 const values:Record<string,string>={nama:c.name||'Kak',toko:bot.storeName?.trim()||'toko kami',invoice:phase.invoice?.invoice?.code??'',total:phase.invoice?'Rp'+phase.invoice.total.toLocaleString('id-ID'):''};
 return rule.template.replace(/\{([^{}]+)\}/g,(_,name:string)=>values[name]??'').slice(0,850)+'\n\nBalas STOP FOLLOWUP untuk berhenti menerima pengingat.';
}
function manualText(text:string,c:Customer,bot:Bot){
 return text.replace(/\{(nama|toko)\}/g,(_,key:string)=>key==='nama'?c.name||'Kak':bot.storeName?.trim()||'toko kami').slice(0,850)+'\n\nBalas STOP FOLLOWUP untuk berhenti menerima pengingat.';
}
// The same daily budget, window, verified recipient and consent apply to both paths.
// A direct send is claimed without ever becoming an automatic retry candidate.
export async function manualFollowup(db:DB,id:string,v:Record<string,unknown>,send:NoticeSender|undefined,now=Date.now()){
 if(!validId(id)||!plain(v.text,600)||!['now','schedule'].includes(String(v.mode))||typeof v.requestId!=='string'||!(/^[a-f0-9-]{36}$/i.test(v.requestId)))return fail(400,'Lengkapi pesan (maksimal 600 karakter), mode dan ID permintaan.');
 const mode=v.mode,text=v.text.trim(),requestId=v.requestId,marker='ec:fu-manual:'+id+':'+requestId;
 if(mode==='now'&&!send)return fail(409,'Koneksi pengiriman belum tersedia.');
 const dueAt=mode==='now'?now:v.dueAt;
 if(!integer(dueAt,now,now+30*DAY)||(mode==='schedule'&&dueAt<=now))return fail(400,'Pilih jadwal masa depan maksimal 30 hari.');
 const claimed=await db.transaction(async tx=>{
  if(await tx.get(marker))return fail(409,'Permintaan ini sudah diproses. Periksa antrean atau riwayat sebelum mencoba lagi.');
  const cfg=await getSettings(tx),c=await tx.get<Customer>(customerKey(id)),jid=recipient(c,id),state=await getState(tx,id);
  if(!c||!jid)return fail(409,'Kontak harus memiliki chat pribadi dan nomor terverifikasi.');
  if(!state||!hasConsent(state,now)||dueAt>=state.consent.at+CONSENT_TTL)return fail(409,'Persetujuan pelanggan aktif hingga jadwal diperlukan.');
  const bot=await tx.get<Bot>('ec:bot');if(!bot?.enabled)return fail(409,'Aktifkan chatbot terlebih dahulu.');
  const h=await tx.get<Handoff>('ec:handoff:'+id);if(h&&h.paused!==false)return fail(409,'Percakapan sedang ditangani admin.');
  if(!isFollowWindow(cfg,dueAt))return fail(409,'Pilih waktu dalam jam pengiriman WIB.');
  if((state.lastAttemptAt??0)+COOLDOWN>dueAt)return fail(409,'Tunggu minimum 24 jam sejak percobaan follow-up terakhir.');
  const q=await getQueue(tx);if(q.some(j=>j.customerId===id))return fail(409,'Sudah ada jadwal aktif. Batalkan terlebih dahulu.');
  const job:Job={id:crypto.randomUUID(),customerId:id,rule:'manual',phase:'manual:'+requestId,text,revision:cfg.revision,createdAt:now,dueAt,expiresAt:dueAt+EXPIRY,activityAt:c.updatedAt};
  if(mode==='schedule'){
   if(q.length>=FOLLOWUP_MAX_QUEUE)return fail(409,'Antrean penuh.');
   await tx.put(QUEUE,sortQueue([...q,job]));await tx.put(marker,true);return {job};
  }
  const day=followDay(now),prev=await tx.get<Ledger>(QUOTA),used=prev?.day===day?prev.attempted:0;
  if(used>=cfg.dailyLimit)return fail(409,'Batas percobaan harian tercapai.');
  const row:History={...job,at:now,state:'sending'},logKey=historyKey(job,now);
  await tx.put(stateKey(id),{...state,lastAttemptAt:now});await tx.put(QUOTA,{day,attempted:used+1});await tx.put(logKey,row);await tx.put(marker,true);
  return {job,logKey,jid,text:manualText(text,c,bot)};
 });
 if(!claimed.logKey||!claimed.jid||!claimed.text)return {job:claimed.job,state:'scheduled' as const};
 let sent:Awaited<ReturnType<NoticeSender>>;try{sent=await send!(claimed.jid,claimed.text)}catch{sent={state:'unknown'}}
 try{await db.transaction(async tx=>{const current=await tx.get<History>(claimed.logKey!);if(current?.state==='sending')await tx.put(claimed.logKey!,{...current,state:sent.state,...(sent.state==='submitted'?{messageId:sent.messageId}:sent.state==='not_sent'?{reason:sent.reason}:{})})})}catch{/* Never resend a claimed direct attempt. */}
 if(sent.state!=='not_sent')await recordCrmOutgoing(db,id,'followup',claimed.text,sent.state);
 return {job:claimed.job,...sent};
}
async function claim(db:DB,id:string,now:number){
 return db.transaction(async tx=>{
  const cfg=await getSettings(tx);if(!isFollowWindow(cfg,now))return;
  const q=await getQueue(tx),job=q.find(j=>j.id===id);if(!job||job.dueAt>now||(job.rule!=='manual'&&!cfg.enabled))return;
  const rest=q.filter(j=>j.id!==id);
  const suppress=async(reason:string)=>{const row:History={...job,at:now,state:'cancelled',reason};await tx.put(QUEUE,rest);await tx.put(historyKey(job,now),row);return undefined};
  if(job.expiresAt<=now||job.revision!==cfg.revision)return suppress('expired_or_changed');
  const s=await getState(tx,job.customerId);if(!s||!hasConsent(s,now))return suppress('no_consent');
  if(job.rule!=='manual'&&s.attempted[job.rule]===job.phase)return suppress('already_attempted');
  if(job.rule!=='manual'&&s.replied?.[job.rule]===job.phase)return suppress('customer_replied');
  const c=await tx.get<Customer>(customerKey(job.customerId)),jid=recipient(c,job.customerId);
  if(!c||!jid)return suppress('recipient_unavailable');
  if(c.updatedAt>job.activityAt)return suppress('customer_activity');
  const bot=await tx.get<Bot>('ec:bot');if(!bot?.enabled)return suppress('bot_disabled');
  const h=await tx.get<Handoff>('ec:handoff:'+job.customerId);if(h&&h.paused!==false)return suppress('handoff');
  const phase=job.rule==='manual'?undefined:await currentPhase(tx,c,job.customerId);
  if(job.rule!=='manual'&&(!phase||phase.rule!==job.rule||phase.phase!==job.phase||!cfg.rules[job.rule].enabled))return suppress('phase_changed');
  if(job.rule==='manual'&&!plain(job.text,600))return suppress('expired_or_changed');
  if((s.lastAttemptAt??0)+COOLDOWN>now)return suppress('cooldown');
  const day=followDay(now),prev=await tx.get<Ledger>(QUOTA),used=prev?.day===day?prev.attempted:0;
  if(used>=cfg.dailyLimit)return;
  // Claim before any network call. Even a restart during send cannot repeat.
  const row:History={...job,at:now,state:'sending'},logKey=historyKey(job,now);
  await tx.put(QUEUE,rest);
  await tx.put(stateKey(job.customerId),{...s,attempted:job.rule==='manual'?s.attempted:{...s.attempted,[job.rule]:job.phase},lastAttemptAt:now});
  await tx.put(QUOTA,{day,attempted:used+1});
  await tx.put(logKey,row);
  return {row,logKey,jid,text:job.rule==='manual'?manualText(job.text!,c,bot):followText(cfg.rules[job.rule],c,bot,phase!)};
 });
}
export type FollowupRunner=<T>(id:string,work:()=>Promise<T>)=>Promise<T>;
// Existing watchdog invokes this only while connected. It checks a bounded
// array (one storage row), and inspects at most 10 due jobs / attempts at most 2.
export async function runFollowupTick(db:DB,send:NoticeSender,online:()=>boolean,serial:FollowupRunner=(_id,fn)=>fn(),clock=Date.now){
 const now=clock(),cfg=await getSettings(db);
 if(!online()||!isFollowWindow(cfg,now))return {inspected:0,attempted:0};
 const ledger=await db.get<Ledger>(QUOTA);if(ledger?.day===followDay(now)&&ledger.attempted>=cfg.dailyLimit)return {inspected:0,attempted:0};
 const due=(await getQueue(db)).filter(j=>j.dueAt<=now&&(cfg.enabled||j.rule==='manual')).slice(0,FOLLOWUP_MAX_INSPECT);let attempted=0,inspected=0;
 for(const j of due){
  if(!online()||attempted>=FOLLOWUP_MAX_PER_TICK)break;inspected++;
  const outcome=await serial(j.customerId,async()=>{
   if(!online())return false;
   const claimed=await claim(db,j.id,clock());if(!claimed)return false;
   let sent:Awaited<ReturnType<NoticeSender>>;
   if(!online())sent={state:'not_sent',reason:'offline'};
   else try{sent=await send(claimed.jid,claimed.text)}catch{sent={state:'unknown'}}
   try{await db.transaction(async tx=>{
    const current=await tx.get<History>(claimed.logKey);if(current?.state!=='sending')return;
    await tx.put(claimed.logKey,{...current,state:sent.state,...(sent.state==='submitted'?{messageId:sent.messageId}:sent.state==='not_sent'?{reason:sent.reason}:{})});
   })}catch{/* Claimed sending stays unknown; never resend automatically. */}
   if(sent.state!=='not_sent')await recordCrmOutgoing(db,j.customerId,'followup',claimed.text,sent.state);
   return true;
  });
  if(outcome)attempted++;
 }
 return {inspected,attempted};
}
const reasonLabels:Record<string,string>={pending_manual:'Sudah ada jadwal aktif; batalkan terlebih dahulu.',disabled:'Otomasi belum aktif.',consent_required:'Persetujuan aktif diperlukan.',recipient_unavailable:'Nomor WhatsApp terverifikasi dan chat masuk diperlukan.',bot_disabled:'Aktifkan chatbot terlebih dahulu.',handoff:'Percakapan sedang ditangani admin.',no_eligible_phase:'Tidak ada tahap/invoice yang memenuhi syarat.',rule_disabled:'Aturan untuk tahap ini belum aktif.',already_attempted:'Follow-up tahap/invoice ini sudah dicoba; tidak dikirim ulang.',customer_replied:'Pelanggan membalas sebelum jadwal. Tunggu tahap baru atau persetujuan ulang dari pelanggan.',queue_full:'Antrean penuh (maksimal 100).',consent_expires:'Persetujuan akan kedaluwarsa sebelum jadwal.',order_changed:'Invoice sudah berubah.'};
async function contactView(db:Store,id:string,now:number){
 const c=await db.get<Customer>(customerKey(id));if(!c)return fail(404,'Pelanggan tidak ditemukan.');
 const [state,q,cfg]=await Promise.all([getState(db,id),getQueue(db),getSettings(db)]),phase=await currentPhase(db,c,id);
 let reason=phaseEligibility(cfg,state,phase,now)??null;
 if(!recipient(c,id))reason='recipient_unavailable';
 else if(!(await db.get<Bot>('ec:bot'))?.enabled)reason='bot_disabled';
 else {const h=await db.get<Handoff>('ec:handoff:'+id);if(h&&h.paused!==false)reason='handoff'}
 const pending=q.find(j=>j.customerId===id)??null;
 const manualReason=['recipient_unavailable','bot_disabled','handoff'].includes(reason??'')?reason:!hasConsent(state,now)?'consent_required':pending?'pending_manual':null;
 return {id,name:c.name,phone:c.phone,manualReason,manualReasonMessage:manualReason?reasonLabels[manualReason]:null,eligibleRecipient:!!recipient(c,id),consent:state?.consent??null,consentActive:!!hasConsent(state,now),consentExpiresAt:state?.consent.status==='granted'?state.consent.at+CONSENT_TTL:null,lastAttemptAt:state?.lastAttemptAt??null,rule:phase?.rule??null,reason,reasonMessage:reason?reasonLabels[reason]:null,pending:q.find(j=>j.customerId===id)??null};
}
export async function followupRequest(req:Request,db:DB,readBody:(req:Request)=>Promise<Record<string,unknown>>,send?:NoticeSender){
 const url=new URL(req.url),[resource,id,extra]=url.pathname.slice('/api/v1/followup/'.length).split('/'),method=req.method,now=Date.now();
 try{
  if(extra!==undefined)return fail(404,'Not found');
  if(resource==='settings'&&!id){
   if(method==='GET')return json(await getSettings(db));
   if(method==='PUT'){
    const v=validateSettings(await readBody(req)),result=await db.transaction(async tx=>{
     const before=await getSettings(tx);
     if(JSON.stringify({enabled:before.enabled,dailyLimit:before.dailyLimit,startHour:before.startHour,endHour:before.endHour,rules:before.rules})===JSON.stringify(v))return {settings:before,cleared:0};
     const next={...v,revision:before.revision+1},q=await getQueue(tx);
     await tx.put(SETTINGS,next);if(q.length)await tx.put(QUEUE,[]);
     return {settings:next,cleared:q.length};
    });return json(result);
   }
  }
  if(resource==='queue'&&!id&&method==='GET'){
   const q=await getQueue(db),cfg=await getSettings(db),ledger=await db.get<Ledger>(QUOTA);
   return json({items:q,queued:q.length,capacity:FOLLOWUP_MAX_QUEUE,dailyAttempted:ledger?.day===followDay(now)?ledger.attempted:0,dailyLimit:cfg.dailyLimit,day:followDay(now),enabled:cfg.enabled,insideWindow:isFollowWindow(cfg,now)});
  }
  if(resource==='history'&&!id&&method==='GET'){
   const cursor=url.searchParams.get('cursor'),limit=Math.max(1,Math.min(50,Math.trunc(Number(url.searchParams.get('limit')??30))||30));
   if(cursor&&(!cursor.startsWith(HISTORY)||cursor.length>120))return fail(400,'Cursor tidak valid.');
   const rows=[...await db.list<History>({prefix:HISTORY,limit:limit+1,...(cursor?{startAfter:cursor}:{})})];
   return json({items:rows.slice(0,limit).map(([,j])=>j.state==='sending'&&now-j.at>2*MIN?{...j,state:'unknown',reason:'interrupted'}:j),nextCursor:rows.length>limit?rows[limit-1][0]:null});
  }
  if(id&&!validId(id))return fail(400,'ID pelanggan tidak valid.');
  if(resource==='contacts'&&id){
   if(method==='GET')return json(await contactView(db,id,now));
   if(method==='PUT'){
    const v=await readBody(req);if(v.status!=='granted'&&v.status!=='revoked')return fail(400,'Pilih status persetujuan.');
    if(v.status==='granted'&&(v.confirm!==true||!plain(v.note,160)))return fail(400,'Catat persetujuan eksplisit pelanggan sebelum mengaktifkan.');
    await db.transaction(async tx=>{
     const c=await tx.get<Customer>(customerKey(id));if(!c)return fail(404,'Pelanggan tidak ditemukan.');
     if(v.status==='granted'&&!recipient(c,id))return fail(409,'Kontak belum pernah chat dengan nomor terverifikasi.');
     await setConsent(tx,id,v.status as Consent['status'],'admin',now,v.status==='granted'?(v.note as string).trim():undefined);
    });return json(await contactView(db,id,now));
   }
  }
  if(resource==='manual'&&id&&method==='POST')return json(await manualFollowup(db,id,await readBody(req),send,now),201);
  if(resource==='schedule'&&id&&method==='POST'){
   if(!(await db.get<Customer>(customerKey(id))))return fail(404,'Pelanggan tidak ditemukan.');
   const result=await scheduleFollowup(db,id,now);if(!result.job)return fail(409,reasonLabels[result.reason??'']??'Tidak dapat menjadwalkan follow-up.');
   return json(result.job,201);
  }
  if(resource==='cancel'&&id&&method==='POST'){
   const old=await db.transaction(async tx=>{
    const pending=await removePending(tx,id);
    if(pending)await tx.put(historyKey(pending,now),{...pending,at:now,state:'cancelled',reason:'manual'} satisfies History);
    return pending;
   });return json({cancelled:!!old});
  }
  return fail(404,'Not found');
 }catch(e){if(e instanceof FollowError)return json({error:e.message},e.status);throw e}
}
