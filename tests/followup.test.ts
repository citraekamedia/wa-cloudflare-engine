import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureIncoming,commerceRequest,claimInvoice,defaultBot,type Incoming,type NoticeSender,type Order} from '../src/commerce.ts';
import {cancelFollowupMediaActivity,defaultFollowSettings,followCommand,followDay,isFollowWindow,nextFollowWindow,followupIncoming,followupOrderChanged,runFollowupTick,scheduleFollowup,manualFollowup,FOLLOWUP_MAX_QUEUE,type FollowSettings} from '../src/followup.ts';
import {incomingMediaActivity,incomingMediaCaption,incomingText} from '../src/incoming-text.ts';
import {allowedDuringTakeover} from '../src/sales.ts';
const BASE=Date.parse('2026-12-30T02:00:00Z'),HOUR=3600000,DAY=24*HOUR;
const phone='6281234567890',id='pn-'+phone,other='6289876543210',otherId='pn-'+other;
class Store{
 rows=new Map<string,unknown>();writes=0;operation:Promise<unknown>=Promise.resolve();failFinal=false;
 async get<T>(k:string){return structuredClone(this.rows.get(k)) as T|undefined}
 async put(k:string,v:unknown){if(this.failFinal&&k.startsWith('ec:fu-history:')&&(v as any)?.state!=='sending')throw Error('synthetic log failure');this.writes++;this.rows.set(k,structuredClone(v))}
 async delete(k:string){return this.rows.delete(k)}
 async list<T>(o:{prefix:string;limit?:number;startAfter?:string}){return new Map([...this.rows].filter(([k])=>k.startsWith(o.prefix)&&(!o.startAfter||k>o.startAfter)).sort(([a],[b])=>a<b?-1:a>b?1:0).slice(0,o.limit??100).map(([k,v])=>[k,structuredClone(v) as T]))}
 transaction<T>(fn:(s:Store)=>Promise<T>){const run=async()=>{const old=structuredClone(this.rows);try{return await fn(this)}catch(e){this.rows=old;throw e}};const task=this.operation.then(run,run);this.operation=task.catch(()=>{});return task}
 get db(){return this as unknown as DurableObjectStorage}
 async call(path:string,method='GET',body?:unknown,send?:NoticeSender){const r=await commerceRequest(new Request('https://local.test/api/v1/'+path,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),this.db,send);return {status:r.status,data:await r.json() as any}}
 async fu(path:string,method='GET',body?:unknown){return this.call('followup/'+path,method,body)}
 async cfg(patch:Partial<FollowSettings>={}){const cfg:FollowSettings={...structuredClone(defaultFollowSettings),enabled:true,rules:Object.fromEntries(Object.entries(defaultFollowSettings.rules).map(([k,v])=>[k,{...v,enabled:true,delayMinutes:60}])) as FollowSettings['rules'],...patch};const r=await this.fu('settings','PUT',cfg);assert.equal(r.status,200);return r.data.settings as FollowSettings}
 async queue(){return (await this.fu('queue')).data.items}
 async history(){return (await this.fu('history')).data.items}
 async contact(p=phone){return this.get<any>('ec:customer:pn-'+p)}
}
let messageNumber=0;
const msg=(text:string,p=phone,at=BASE,lid?:string):Incoming=>({id:'m'+(++messageNumber),phone:p,jid:lid??p+'@s.whatsapp.net',...(lid?{lid}:{}),text,receivedAt:at});
async function incoming(s:Store,text:string,p=phone,at=BASE,fresh=true,lid?:string){const item=msg(text,p,at,lid);let eligible=false;await captureIncoming(s.db,item,x=>{eligible=x.followupEligible});return followupIncoming(s.db,'pn-'+p,item,fresh,at,eligible)}
async function setup(patch:Partial<FollowSettings>={}){const s=new Store();await s.put('ec:bot',{...defaultBot,enabled:true,storeName:'Toko Uji'});await s.cfg(patch);await incoming(s,'Halo');return s}
async function grant(s:Store,p=phone,now=BASE){const r=await incoming(s,'SETUJU FOLLOWUP',p,now);assert.equal(r.handled,true);assert.equal(r.canSchedule,true);return r}
async function schedule(s:Store,p=phone,now=BASE){const j=await scheduleFollowup(s.db,'pn-'+p,now);assert.ok(j.job,j.reason);return j.job}
const online=()=>true,offline=()=>false;
function sender(log:any[],state:'submitted'|'unknown'|'not_sent'='submitted'):NoticeSender{return async(jid,text)=>{log.push({jid,text});return state==='submitted'?{state,messageId:'mock-'+log.length}:state==='not_sent'?{state,reason:'offline'}:{state}}}
function tick(s:Store,log:any[],at:number,state:'submitted'|'unknown'|'not_sent'='submitted',isOnline=online){return runFollowupTick(s.db,sender(log,state),isOnline,undefined,()=>at)}
async function putOrder(s:Store,status:Order['status']='pending',claimed=false,p=phone,orderId='order-test',at=BASE){
 const o:Order={id:orderId,customerId:'pn-'+p,items:[],total:25000,currency:'IDR',status,createdAt:at,updatedAt:at,invoice:{code:'INV-0123456789ABCDEF',payment:{methods:[],instructions:''},storeName:'Toko Uji',...(claimed?{claimedAt:at}:{})}};
 await s.put('ec:order:'+o.id,o);await s.put('ec:invoice-code:'+o.invoice!.code,o.id);await s.put('ec:latest-invoice:'+o.customerId,o.id);return o;
}
test('default follow-up disabled, inbox has no additional writes and settings validate strictly',async()=>{
 const s=new Store();assert.equal((await s.fu('settings')).data.enabled,false);const before=s.writes;await captureIncoming(s.db,msg('halo'));assert.equal(s.writes-before,3);assert.equal((await scheduleFollowup(s.db,id,BASE)).reason,'disabled');
 const cfg=structuredClone(defaultFollowSettings);
 for(const bad of [{...cfg,dailyLimit:31},{...cfg,startHour:20,endHour:8},{...cfg,rules:{...cfg.rules,invoice:{...cfg.rules.invoice,delayMinutes:5}}},{...cfg,rules:{...cfg.rules,prospect:{...cfg.rules.prospect,template:'{invoice}'}}},{...cfg,rules:{...cfg.rules,invoice:{...cfg.rules.invoice,template:'{unknown}'}}}])assert.equal((await s.fu('settings','PUT',bad)).status,400);
 assert.equal((await s.fu('run','POST',{})).status,404);
});
test('consent command explicit, stale opt-in ignored, STOP honored even while disabled',async()=>{
 const s=await setup();assert.equal((await scheduleFollowup(s.db,id,BASE)).reason,'consent_required');
 assert.match((await incoming(s,'FOLLOWUP')).reply??'',/SETUJU FOLLOWUP/);assert.equal((await s.get<any>('ec:fu-contact:'+id)),undefined);
 assert.equal((await incoming(s,'SETUJU FOLLOWUP',phone,BASE,false)).canSchedule,false);
 await grant(s);assert.equal((await s.get<any>('ec:fu-contact:'+id)).consent.status,'granted');await schedule(s);
 await s.cfg({enabled:false});await s.put('ec:bot',{...defaultBot,enabled:false});
 const stop=await incoming(s,'STOP FOLLOWUP',phone,BASE+HOUR,false);assert.equal(stop.handled,true);assert.equal(stop.reply,undefined);assert.equal((await s.get<any>('ec:fu-contact:'+id)).consent.status,'revoked');assert.deepEqual(await s.queue(),[]);
 assert.equal(followCommand('  STOP promo! '),'stop');assert.equal(followCommand('saya mau stop produk'),undefined);
 assert.equal(allowedDuringTakeover('STOP FOLLOWUP'),true);
 await s.cfg();await s.put('ec:bot',{...defaultBot,enabled:true});assert.equal((await scheduleFollowup(s.db,id,BASE+HOUR)).reason,'consent_required');
 assert.equal((await s.fu('contacts/'+id,'PUT',{status:'granted',confirm:true,note:'catatan'})).status,409);
 await grant(s,phone,BASE+HOUR);assert.ok(await schedule(s,phone,BASE+HOUR));
});
test('manual consent requires known private chat, explicit note, and cannot override opt-out',async()=>{
 const s=await setup();
 const manual=(await s.call('crm/customers','POST',{phone:other,name:'Manual'})).data;
 assert.equal(manual.id,otherId);assert.equal((await s.fu('contacts/'+otherId,'PUT',{status:'granted',confirm:true,note:'Telah setuju'})).status,409);
 assert.equal((await s.fu('contacts/'+id,'PUT',{status:'granted',confirm:false,note:'Telah setuju'})).status,400);
 assert.equal((await s.fu('contacts/'+id,'PUT',{status:'granted',confirm:true,note:''})).status,400);
 const r=await s.fu('contacts/'+id,'PUT',{status:'granted',confirm:true,note:'Persetujuan eksplisit di chat'});assert.equal(r.status,200);assert.equal(r.data.consent.source,'admin');assert.equal(r.data.consentActive,true);
 const j=await s.fu('schedule/'+id,'POST',{});assert.equal(j.status,201);assert.equal((await s.fu('schedule/'+id,'POST',{})).data.id,j.data.id);
 assert.equal((await s.fu('contacts/'+id,'PUT',{status:'revoked'})).status,200);assert.equal((await s.queue()).length,0);
 assert.equal((await s.fu('schedule/'+id,'POST',{})).status,409);
});
test('same settings save does not cancel jobs; changed settings cancel all pending with consent retained',async()=>{
 const s=await setup();await grant(s);const j=await schedule(s);const cfg=(await s.fu('settings')).data;
 const same=await s.fu('settings','PUT',cfg);assert.equal(same.data.cleared,0);assert.equal(same.data.settings.revision,cfg.revision);assert.equal((await s.queue())[0].id,j.id);
 const changed=await s.fu('settings','PUT',{...cfg,dailyLimit:11});assert.equal(changed.data.cleared,1);assert.equal(changed.data.settings.revision,cfg.revision+1);assert.deepEqual(await s.queue(),[]);assert.equal((await s.get<any>('ec:fu-contact:'+id)).consent.status,'granted');
 assert.ok(await schedule(s));
});
test('incoming capture atomically cancels old job and dedup does not cancel a new job',async()=>{
 const s=await setup();await grant(s);const first=await schedule(s);const reply=msg('Masih ada pertanyaan',phone,BASE+HOUR/2);
 let eligible=false;await captureIncoming(s.db,reply,x=>{eligible=x.followupEligible});assert.equal(eligible,true);assert.equal((await s.queue()).length,0);
 assert.equal((await scheduleFollowup(s.db,id,BASE+HOUR/2)).reason,'customer_replied');await s.call('crm/customers/'+id,'PUT',{stage:'interested'});
 const second=await schedule(s,phone,BASE+HOUR/2);assert.notEqual(second.id,first.id);assert.ok(second.dueAt>first.dueAt);
 assert.equal(await captureIncoming(s.db,reply),undefined);assert.equal((await s.queue())[0].id,second.id);
 const stop=msg('STOP',phone,BASE+HOUR);await captureIncoming(s.db,stop);assert.equal((await s.queue()).length,0);assert.equal((await s.get<any>('ec:fu-contact:'+id)).consent.status,'revoked');
});
test('media reply cancels pending without storing attachments or sending any reply',async()=>{
 const s=await setup();await grant(s);await schedule(s);const before=[...s.rows.keys()];
 const image={imageMessage:{caption:'bukti pembayaran'}} as any;
 assert.equal(incomingText(image),undefined);assert.equal(incomingMediaActivity(image),true);assert.equal(incomingMediaCaption(image),'bukti pembayaran');
 assert.equal(incomingMediaActivity({protocolMessage:{}} as any),false);
 assert.equal(await cancelFollowupMediaActivity(s.db,id),true);assert.deepEqual(await s.queue(),[]);assert.deepEqual([...s.rows.keys()],before);assert.equal((await scheduleFollowup(s.db,id,BASE+MINUTE)).reason,'customer_replied');
});
test('WIB quiet hours and next allowed window are deterministic across midnight',()=>{
 const cfg=defaultFollowSettings,late=Date.parse('2026-12-30T13:00:00Z'),next=Date.parse('2026-12-31T01:00:00Z');
 assert.equal(isFollowWindow(cfg,BASE),true);assert.equal(isFollowWindow(cfg,late),false);assert.equal(nextFollowWindow(cfg,late),next);
 assert.equal(nextFollowWindow(cfg,Date.parse('2026-12-31T00:20:00Z')),next);
 assert.equal(followDay(Date.parse('2026-12-30T18:00:00Z')),'2026-12-31');
});
test('due job submits once, uses personal template and opt-out, CRM history optional',async()=>{
 const s=await setup();await s.call('crm/customers/'+id,'PUT',{name:'Budi',stage:'interested'});await grant(s);
 const settings=(await s.call('crm/settings')).data;await s.call('crm/settings','PUT',{...settings,saveOutgoing:true});
 const j=await schedule(s);assert.equal(j.rule,'interested');assert.equal(j.dueAt,BASE+HOUR);
 const logs:any[]=[];assert.equal((await tick(s,logs,j.dueAt-1)).attempted,0);assert.equal((await tick(s,logs,j.dueAt,'submitted',offline)).attempted,0);assert.equal((await s.queue()).length,1);
 assert.equal((await tick(s,logs,j.dueAt)).attempted,1);assert.equal(logs.length,1);assert.equal(logs[0].jid,phone+'@s.whatsapp.net');assert.match(logs[0].text,/Budi.*Toko Uji/);assert.match(logs[0].text,/STOP FOLLOWUP/);
 assert.equal((await tick(s,logs,j.dueAt+MINUTE)).attempted,0);assert.equal(logs.length,1);assert.equal((await scheduleFollowup(s.db,id,j.dueAt+MINUTE)).reason,'already_attempted');
 const hist=await s.history();assert.equal(hist.length,1);assert.equal(hist[0].state,'submitted');assert.ok(hist[0].messageId);assert.equal(hist[0].text,undefined);
 assert.equal((await s.call('crm/history/'+id+'?direction=out')).data.items[0].actor,'followup');
});
const MINUTE=60000;
test('unknown or interrupted result is never retried, including after process restart',async()=>{
 const s=await setup();await grant(s);const j=await schedule(s);const logs:any[]=[];s.failFinal=true;
 assert.equal((await tick(s,logs,j.dueAt,'unknown')).attempted,1);assert.equal(logs.length,1);assert.equal((await s.queue()).length,0);
 const restarted=new Store();restarted.rows=structuredClone(s.rows);
 assert.equal((await tick(restarted,logs,j.dueAt+3*MINUTE)).attempted,0);assert.equal((await scheduleFollowup(restarted.db,id,j.dueAt+3*MINUTE)).reason,'already_attempted');assert.equal(logs.length,1);
 const row=[...restarted.rows].find(([k])=>k.startsWith('ec:fu-history:'))?.[1] as any;assert.equal(row.state,'sending');assert.equal((await restarted.fu('history')).status,200);
});
test('two simultaneous ticks cannot double-submit a claimed job',async()=>{
 const s=await setup();await grant(s);const j=await schedule(s);const logs:any[]=[];await Promise.all([tick(s,logs,j.dueAt),tick(s,logs,j.dueAt)]);assert.equal(logs.length,1);assert.equal((await s.history()).length,1);
});
test('verified LID alias allowed; unresolved LID never eligible',async()=>{
 const s=await setup();const lid='1234567890123@lid';await incoming(s,'SETUJU FOLLOWUP',phone,BASE,true,lid);const j=await schedule(s);const logs:any[]=[];await tick(s,logs,j.dueAt);assert.equal(logs[0].jid,lid);
 const unresolved:Incoming={id:'opaque',jid:'112233445566@lid',text:'SETUJU FOLLOWUP',receivedAt:BASE};
 await captureIncoming(s.db,unresolved);const r=await followupIncoming(s.db,'lid-112233445566',unresolved,true,BASE);assert.equal(r.canSchedule,false);assert.match(r.reply??'',/identitas chat/);
});
test('send-time checks suppress jobs for human takeover, stage changes, bot off, activity and expired consent',async()=>{
 for(const reason of ['handoff','phase_changed','bot_disabled','customer_activity','no_consent','expired_or_changed']){
  const s=await setup();await grant(s);const j=await schedule(s);
  if(reason==='handoff')await s.put('ec:handoff:'+id,{status:'handling',paused:true});
  if(reason==='phase_changed'){const c=await s.contact();await s.put('ec:customer:'+id,{...c,crm:{stage:'negotiation',tags:[],notes:'',stageLocked:false}})}
  if(reason==='bot_disabled')await s.put('ec:bot',{...defaultBot,enabled:false});
  if(reason==='customer_activity'){const c=await s.contact();await s.put('ec:customer:'+id,{...c,updatedAt:j.createdAt+1})}
  if(reason==='no_consent'){const st=await s.get<any>('ec:fu-contact:'+id);await s.put('ec:fu-contact:'+id,{...st,consent:{...st.consent,at:BASE-90*DAY}})}
  if(reason==='expired_or_changed'){const q=await s.queue();await s.put('ec:fu-queue',q.map((v:any)=>({...v,expiresAt:j.dueAt})))}
  const log:any[]=[];assert.equal((await tick(s,log,j.dueAt)).attempted,0,reason);assert.equal(log.length,0);assert.equal((await s.queue()).length,0);assert.equal((await s.history())[0].reason,reason);
 }
});
test('invoice reminder waits only for pending unclaimed invoice; verified and claimed statuses suppress',async()=>{
 const s=await setup();await grant(s);const o=await putOrder(s);const j=await schedule(s);assert.equal(j.rule,'invoice');assert.equal(j.invoiceId,o.id);
 assert.ok((await claimInvoice(s.db,id,o.invoice!.code))?.invoice?.claimedAt);const log:any[]=[];assert.equal((await tick(s,log,j.dueAt)).attempted,0);assert.equal(log.length,0);assert.equal((await s.history())[0].reason,'phase_changed');
 const s2=await setup();await grant(s2);const o2=await putOrder(s2);const j2=await schedule(s2);await s2.put('ec:order:'+o2.id,{...o2,status:'confirmed'});const log2:any[]=[];await tick(s2,log2,j2.dueAt);assert.equal(log2.length,0);
});
test('real status route cancels invoice reminder and schedules post-sale after current invoice fulfilled',async()=>{
 const s=await setup();const now=Date.now();await grant(s,phone,now);const o=await putOrder(s,'pending',false,phone,'status-test',now);await schedule(s,phone,now);
 const wire:NoticeSender=async()=>({state:'submitted',messageId:'synthetic'});
 assert.equal((await s.call('orders/'+o.id+'/status','PUT',{status:'confirmed'},wire)).status,200);assert.equal((await s.queue()).length,0);
 assert.equal((await s.call('orders/'+o.id+'/status','PUT',{status:'processing'},wire)).status,200);
 assert.equal((await s.call('orders/'+o.id+'/status','PUT',{status:'fulfilled'},wire)).status,200);const jobs=await s.queue();assert.equal(jobs.length,1);assert.equal(jobs[0].rule,'after_sale');assert.equal(jobs[0].invoiceId,o.id);
 const log:any[]=[];await tick(s,log,jobs[0].dueAt);assert.equal(log.length,1);assert.match(log[0].text,/INV-0123456789ABCDEF/);
 await followupOrderChanged(s.db,{...o,status:'fulfilled'},jobs[0].dueAt);assert.equal((await s.queue()).length,0);
});
test('cooldown across stages and per-day cap, max two attempts on each watchdog run',async()=>{
 const s=await setup({dailyLimit:3});
 const phones=[phone,other,'6281234567891','6281234567892'];for(const p of phones){await grant(s,p);await schedule(s,p)}
 const log:any[]=[];assert.equal((await tick(s,log,BASE+HOUR)).attempted,2);assert.equal((await tick(s,log,BASE+HOUR)).attempted,1);assert.equal((await tick(s,log,BASE+HOUR)).attempted,0);assert.equal(log.length,3);
 const sentId='pn-'+log[0].jid.split('@')[0],c=await s.get<any>('ec:customer:'+sentId);await s.put('ec:customer:'+sentId,{...c,crm:{stage:'interested',tags:[],notes:'',stageLocked:false}});
 const next=await scheduleFollowup(s.db,sentId,BASE+2*HOUR);assert.ok(next.job);assert.ok(next.job.dueAt>=BASE+HOUR+DAY);
 await tick(s,log,BASE+HOUR+DAY);assert.ok(log.length>3);
});
test('bounded queue capacity, single active job per customer and manual cancellation log',async()=>{
 const s=await setup();
 for(let n=0;n<FOLLOWUP_MAX_QUEUE;n++){const p='62855555'+String(n).padStart(4,'0'),cid='pn-'+p;await s.put('ec:customer:'+cid,{id:cid,phone:p,jid:p+'@s.whatsapp.net',name:'',updatedAt:BASE});await s.put('ec:fu-contact:'+cid,{consent:{status:'granted',source:'whatsapp',at:BASE},attempted:{}});assert.ok((await scheduleFollowup(s.db,cid,BASE)).job)}
 assert.equal((await s.queue()).length,FOLLOWUP_MAX_QUEUE);await grant(s);assert.equal((await scheduleFollowup(s.db,id,BASE)).reason,'queue_full');
 const first=(await s.queue())[0];assert.equal((await s.fu('cancel/'+first.customerId,'POST',{})).data.cancelled,true);
 assert.equal((await s.queue()).length,FOLLOWUP_MAX_QUEUE-1);assert.equal((await s.history())[0].reason,'manual');assert.ok(await schedule(s));assert.equal((await s.queue()).length,FOLLOWUP_MAX_QUEUE);
});
test('history pagination cursor validated and not-sent attempt is not repeated',async()=>{
 const s=await setup();await grant(s);const j=await schedule(s);const log:any[]=[];await tick(s,log,j.dueAt,'not_sent');
 assert.equal((await s.history())[0].state,'not_sent');assert.equal(await scheduleFollowup(s.db,id,j.dueAt+DAY).then(x=>x.reason),'already_attempted');
 assert.equal((await s.fu('history?cursor=ec:order:bad')).status,400);
});

test('manual direct follow-up works with automation disabled and uses shared consent, cooldown and quota',async()=>{
 const s=await setup({enabled:false}),log:any[]=[];const v={mode:'now',text:'Halo {nama}, dari {toko}',requestId:crypto.randomUUID()};
 await assert.rejects(manualFollowup(s.db,id,v,sender(log),BASE),/Persetujuan/);
 const r=await incoming(s,'SETUJU FOLLOWUP');assert.equal(r.handled,true);assert.equal(r.canSchedule,false);
 const res=await manualFollowup(s.db,id,v,sender(log),BASE);assert.equal(res.state,'submitted');assert.equal(log.length,1);assert.match(log[0].text,/Halo Kak, dari Toko Uji[\s\S]*STOP FOLLOWUP/);
 assert.equal((await s.queue()).length,0);assert.equal((await s.history())[0].rule,'manual');assert.equal((await s.get<any>('ec:fu-quota')).attempted,1);
 assert.deepEqual((await s.get<any>('ec:fu-contact:'+id)).attempted,{});
 await assert.rejects(manualFollowup(s.db,id,v,sender(log),BASE),/sudah diproses/);await assert.rejects(manualFollowup(s.db,id,{...v,requestId:crypto.randomUUID()},sender(log),BASE+HOUR),/24 jam/);assert.equal(log.length,1);
});
test('manual future schedule runs on watchdog with automation disabled and is cancelled on reply or opt-out',async()=>{
 const s=await setup({enabled:false}),log:any[]=[];await incoming(s,'SETUJU FOLLOWUP');
 const v={mode:'schedule',text:'Pengingat pribadi',dueAt:BASE+HOUR,requestId:crypto.randomUUID()};
 const r=await manualFollowup(s.db,id,v,undefined,BASE);assert.equal(r.state,'scheduled');assert.equal((await s.queue()).length,1);
 await assert.rejects(manualFollowup(s.db,id,{...v,requestId:crypto.randomUUID()},undefined,BASE),/jadwal aktif/);
 assert.equal((await tick(s,log,BASE)).attempted,0);assert.equal((await tick(s,log,BASE+HOUR)).attempted,1);assert.equal(log.length,1);assert.match(log[0].text,/Pengingat pribadi/);assert.equal((await s.queue()).length,0);
 const next=BASE+DAY+2*HOUR;await manualFollowup(s.db,id,{...v,dueAt:next,requestId:crypto.randomUUID()},undefined,BASE+HOUR);
 await incoming(s,'Sudah dibantu',phone,BASE+2*HOUR);assert.equal((await s.queue()).length,0);assert.equal((await tick(s,log,next)).attempted,0);
 await manualFollowup(s.db,id,{...v,dueAt:next,requestId:crypto.randomUUID()},undefined,BASE+3*HOUR);await incoming(s,'STOP FOLLOWUP',phone,BASE+4*HOUR);assert.equal((await s.queue()).length,0);
 await assert.rejects(manualFollowup(s.db,id,{...v,dueAt:next,requestId:crypto.randomUUID()},undefined,BASE+4*HOUR),/Persetujuan/);
});
test('manual direct claims uncertain result once, rejects outside window and never enqueues a direct retry',async()=>{
 const s=await setup(),log:any[]=[];await grant(s);
 const v={mode:'now',text:'Follow up',requestId:crypto.randomUUID()};
 await assert.rejects(manualFollowup(s.db,id,v,undefined,BASE),/Koneksi/);
 await assert.rejects(manualFollowup(s.db,id,v,sender(log),BASE+14*HOUR),/jam pengiriman/);
 const result=await manualFollowup(s.db,id,v,sender(log,'unknown'),BASE);assert.equal(result.state,'unknown');assert.equal((await s.queue()).length,0);assert.equal((await s.history())[0].state,'unknown');
 await assert.rejects(manualFollowup(s.db,id,v,sender(log),BASE),/sudah diproses/);assert.equal(log.length,1);
});

test('manual authenticated route schedules or sends via provided transport and validates consent',async()=>{
 const s=new Store();await s.put('ec:bot',{...defaultBot,enabled:true});const now=Date.now();
 await captureIncoming(s.db,msg('Halo',phone,now));await s.fu('contacts/'+id,'PUT',{status:'granted',confirm:true,note:'Persetujuan uji'});
 const d=new Date(now+7*HOUR);d.setUTCHours(9,0,0,0);if(d.getTime()-7*HOUR<=now)d.setUTCDate(d.getUTCDate()+1);const dueAt=d.getTime()-7*HOUR;
 const r=await s.call('followup/manual/'+id,'POST',{mode:'schedule',text:'Uji jadwal',dueAt,requestId:crypto.randomUUID()});
 assert.equal(r.status,201);assert.equal(r.data.state,'scheduled');assert.equal((await s.queue())[0].rule,'manual');
 await s.fu('cancel/'+id,'POST',{});const cfg={...defaultFollowSettings,startHour:0,endHour:24};await s.fu('settings','PUT',cfg);
 const log:any[]=[];const result=await s.call('followup/manual/'+id,'POST',{mode:'now',text:'Uji langsung',requestId:crypto.randomUUID()},sender(log));
 assert.equal(result.status,201);assert.equal(result.data.state,'submitted');assert.equal(log.length,1);
});
