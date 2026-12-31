import {systemDiagnostics} from './system-diagnostics.ts';
import {secureResponse,validBearer} from './request-security.ts';
import {HEALTH_KEY,observeHealth,healthSummary,resourceEstimate,type HealthHistory} from './health-monitor.ts';
import {dataManagement} from './data-management.ts';
import {analyticsResponse} from './analytics.ts';
import {getBusiness,sameBusiness,correctRevision,ensureUnifiedCatalog} from './business-modules.ts';
import {followCommand,followupEnabled,cancelFollowupMediaActivity,followupIncoming,runFollowupTick,scheduleFollowup} from './followup.ts';
import {recordCrmOutgoing} from './crm.ts';
import makeWASocket,{initAuthCreds,generateMessageIDV2,type WASocket} from '@whiskeysockets/baileys';
import pino from 'pino';
import {dashboardResponse} from './dashboard.ts';
import {qrSvg} from './qr.ts';
import {authStore} from './auth.ts';
import {BLOCKED_CODE,RESET_PENDING,RESET_CONFIRMATION,resetLocalSession,authNamespace,lidPrefix,cleanupStatus,cleanupRetired} from './session-reset.ts';
import {shouldRetry,validPhone,validText} from './policy.ts';
import {STABLE_MS,HANDSHAKE_MS,WATCHDOG_MS,MAX_RETRIES,retryWait,advanceDelivery,statusFromAck,statusFromReceipt,pnFromJid,normalizeLid,activeAdmin,type Outgoing,type DeliveryState} from './stability.ts';
import {expireInvoicePage,commerceRequest,captureIncoming,customerIdOf,notifyHandoff,recoverHandoffAlerts,recoverOrderNotices,notifyOrder,key,type Handoff,type Order,type NoticeSender,type Bot,requestHandoff,type Incoming as InboxMessage} from './commerce.ts';
import {emitWebhook} from './webhook.ts';
import {salesReply,allowedDuringTakeover} from './sales.ts';
import {requestImage,nextCatalogImage,reserveMediaQuota,type CatalogPhoto} from './product-media.ts';
import {incomingText,incomingMediaActivity,incomingMediaCaption,isCatalogRequest} from './incoming-text.ts';
import {buildCatalogCarousel,buildCatalogCard,buildShoppingButtons,type CarouselItem} from './catalog-carousel.ts';
import {deliverCatalogReply,type MediaOutcome} from './catalog-delivery.ts';
import {probeMedia,probeCarousel,probeCard} from './media-probe.ts';
import {aiStatus,reserveAI,converse,aiCooldown,probeGeminiModel} from './gemini.ts';
import {recoveryDecision} from './recovery.ts';
import {DiagnosticLimiter,KeyedSerial,runtimeSavings} from './optimization.ts';
interface Env {SESSION:DurableObjectNamespace; API_TOKEN?:string; WEBHOOK_URL?:string; WEBHOOK_SECRET?:string; GEMINI_API_KEY?:string; GEMINI_MODEL?:string}
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
type Diagnostic={at:number;event:string;code?:number};
type Status='recovering'|'offline'|'connecting'|'qr'|'online'|'retrying'|'blocked'|'error';
export default {
 async fetch(req:Request,env:Env){
  const url=new URL(req.url);
  if(url.pathname==='/__internal/watchdog')return secureResponse(json({error:'Not found'},404));
  if(url.pathname==='/health'&&req.method==='GET')return secureResponse(json({ok:true,version:'0.9.7',experimental:true}));
  if(req.method==='GET'){const asset=dashboardResponse(url.pathname);if(asset)return secureResponse(asset);}
  if(!env.API_TOKEN||env.API_TOKEN.length<32)return secureResponse(json({error:'Configure API_TOKEN (min 32 chars)'},503));
  if(!await validBearer(req.headers.get('Authorization'),env.API_TOKEN))return secureResponse(new Response(JSON.stringify({error:'Unauthorized'}),{status:401,headers:{'Content-Type':'application/json','WWW-Authenticate':'Bearer'}}));
  return secureResponse(await env.SESSION.get(env.SESSION.idFromName('single-session')).fetch(req));
 },
 async scheduled(_controller:ScheduledController,env:Env){
  // Internal stub only; public fetch rejects this route before authentication.
  const response=await env.SESSION.get(env.SESSION.idFromName('single-session')).fetch('https://internal.invalid/__internal/watchdog',{method:'POST'});
  if(!response.ok)throw Error('Watchdog Durable Object returned '+response.status);
  await response.body?.cancel();
 }
};
export class WhatsAppSession {
 private socket?:WASocket;
 private status:Status='offline';
 private qr?:string;
 private attempts=0;
 private starting?:Promise<void>;
 private epoch=0;
 private reason?:number;
 private connectedSince?:number;
 private lastClosedAt?:number;
 private lastCloseCode?:number;
 private reconnectCount=0;
 private lastWatchdogAt?:number;
 private connectingSince?:number;
 private mediaBusy=false;
 private savings=runtimeSavings();
 private healthAndResource(history:HealthHistory|undefined){const now=Date.now(),health=healthSummary(history,now);return {health,resourceEstimate:resourceEstimate(history,now,health)}}
 private diagnostics=new DiagnosticLimiter();
 private conversations=new KeyedSerial();
 private lastHandoffRecoveryAt?:number;
 private noticeRecoveryRunning=false;
 private followupRunning=false;
 private operation:Promise<unknown>=Promise.resolve();
 constructor(private ctx:DurableObjectState,private env:Env){ctx.blockConcurrencyWhile(async()=>{await ensureUnifiedCatalog(ctx.storage)})}
 private track(task:Promise<unknown>){
  this.ctx.waitUntil(task.catch(()=>this.log('background_task_failed')));
 }
 private serial<T>(work:()=>Promise<T>):Promise<T>{
  const result=this.operation.then(work,work);this.operation=result.catch(()=>{});return result;
 }
 private async log(event:string,code?:number){
  if(!this.diagnostics.allow(event,code)){this.savings.diagnosticWritesAvoided++;return}
  try{await this.ctx.storage.transaction(async txn=>{
   const events=await txn.get<Diagnostic[]>('diagnostics')??[];
   events.unshift({at:Date.now(),event,...(typeof code==='number'&&Number.isFinite(code)?{code}:{})});
   await txn.put('diagnostics',events.slice(0,40));
  })}catch{/* Diagnostics may not interrupt connection. */}
 }
 private async enable(){
  if(this.socket||this.starting)return;
  if(await this.ctx.storage.get<boolean>(RESET_PENDING))return;
  if(await this.ctx.storage.get<number>(BLOCKED_CODE)===401){this.status='blocked';this.reason=401;return;}
  this.attempts=0;this.reason=undefined;await this.ctx.storage.put('attempts',0);await this.ctx.storage.put('recoveryCycles',0);
  await this.ctx.storage.delete('retryAt');await this.ctx.storage.put('enabled',true);await this.log('connect_requested');await this.start();
 }
 private async disable(){
  ++this.epoch;await this.ctx.storage.put('enabled',false);await this.ctx.storage.delete('retryAt');await this.ctx.storage.deleteAlarm();
  const sock=this.socket;this.socket=undefined;this.qr=undefined;this.status='offline';this.reason=undefined;this.connectedSince=undefined;this.attempts=0;await this.ctx.storage.put('attempts',0);
  if(sock)try{await sock.destroy()}catch{await this.log('disconnect_cleanup_failed')}
  await this.log('disconnected');
 }
 private async start(){
  if(this.starting)return this.starting;
  if(this.socket)return;
  this.starting=this.connect().finally(()=>{this.starting=undefined});
  return this.starting;
 }
 private async connect(){
  const epoch=++this.epoch;
  this.status='connecting';this.connectingSince=Date.now();this.qr=undefined;this.connectedSince=undefined;this.attempts=await this.ctx.storage.get<number>('attempts')??0;await this.log('connecting');
  try{
   const auth=await authStore(this.ctx.storage,count=>{this.savings.authWritesAvoided+=count});
   if(epoch!==this.epoch)return;
   await this.ctx.storage.delete('retryAt');await this.ctx.storage.setAlarm(Date.now()+STABLE_MS);
   const sock=makeWASocket({auth:auth.state,logger:pino({level:'silent'}),markOnlineOnConnect:false,connectTimeoutMs:HANDSHAKE_MS,defaultQueryTimeoutMs:45000,keepAliveIntervalMs:25000,syncFullHistory:false});
   this.socket=sock;
   sock.ws.on('close',(code:unknown)=>{if(epoch===this.epoch)this.track(this.log('transport_closed',typeof code==='number'?code:undefined))});
   sock.ws.on('error',()=>{if(epoch===this.epoch)this.track(this.log('transport_error'))});
   sock.ev.on('creds.update',()=>{if(epoch===this.epoch)this.track(auth.save().catch(()=>this.log('auth_persist_failed')))});
   sock.ev.on('connection.update',update=>{
    if(epoch!==this.epoch)return;
    if(update.qr){const first=this.status!=='qr';this.qr=update.qr;this.status='qr';if(first)this.track(this.log('qr_available'))}
    if(update.connection==='open'){this.status='online';this.connectingSince=undefined;this.qr=undefined;this.connectedSince=Date.now();this.reason=undefined;this.track(this.log('connected'));this.track(this.recoverHandoffs(epoch));this.track(this.serial(async()=>{if(epoch===this.epoch&&this.status==='online')await this.ctx.storage.setAlarm(Date.now()+STABLE_MS)}))}
    if(update.connection==='close'){
     this.socket=undefined;this.qr=undefined;this.connectingSince=undefined;
     const error=update.lastDisconnect?.error as {output?:{statusCode?:number}}|undefined;
     const stable=this.connectedSince!==undefined&&Date.now()-this.connectedSince>=STABLE_MS;
     this.connectedSince=undefined;this.status='retrying';
     this.reason=error?.output?.statusCode;this.lastCloseCode=this.reason;this.lastClosedAt=Date.now();this.track(this.log('connection_closed',this.reason));
     this.track(this.serial(async()=>{if(epoch===this.epoch){if(stable){await this.ctx.storage.put('attempts',0);await this.ctx.storage.put('recoveryCycles',0)}await this.scheduleRetry()}}));
    }
   });
   sock.ev.on('messages.upsert',event=>{
    if(epoch!==this.epoch||event.type!=='notify')return;
    for(const m of event.messages){
     const jid=m.key.remoteJid;
     // only private incoming text; no bulk sends, history or groups.
     if(m.key.fromMe||!m.key.id||!jid||!/@(s\.whatsapp\.net|lid)$/.test(jid))continue;
     const caption=incomingMediaCaption(m.message);
     const text=incomingText(m.message)??(typeof caption==='string'&&followCommand(caption)==='stop'?caption:undefined);
     const mediaActivity=typeof text!=='string'&&incomingMediaActivity(m.message);
     if(typeof text!=='string'&&!mediaActivity)continue;
     const item:InboxMessage={id:m.key.id,jid,text:(text??'').slice(0,2000),receivedAt:Date.now()};
     const lid=normalizeLid(jid)??normalizeLid(m.key.remoteJidAlt);
     const phone=pnFromJid(jid)??pnFromJid(m.key.remoteJidAlt);
     const catalogRequest=typeof text==='string'&&isCatalogRequest(text);
     this.track((async()=>{
      if(mediaActivity&&!await followupEnabled(this.ctx.storage))return;
      if(lid&&phone)await this.saveLid(lid,phone,epoch);
      if(lid)item.lid=lid;
      const resolved=phone??(lid?await this.lookupLid(lid,sock,epoch):undefined);
      if(resolved)item.phone=resolved;
      await this.conversations.run(customerIdOf(item),async()=>{
      if(mediaActivity){await cancelFollowupMediaActivity(this.ctx.storage,customerIdOf(item));return}
      let followupEligible=false;
      const incoming=await captureIncoming(this.ctx.storage,item,result=>{
       followupEligible=result.followupEligible;
       if(result.duplicate)this.savings.incomingDuplicates++;else this.savings.incomingAccepted++;
       if(result.customerWriteAvoided)this.savings.customerWritesAvoided++;
      });
      if(!incoming)return;
      if(catalogRequest)await this.log('catalog_request_received');
      const stamp=Number(m.messageTimestamp);
      const fresh=Number.isFinite(stamp)&&Math.abs(Date.now()-stamp*1000)<5*60_000;
      const follow=await followupIncoming(this.ctx.storage,customerIdOf(item),item,fresh,Date.now(),followupEligible).catch(async()=>{await this.log('followup_incoming_failed');return {handled:!!followCommand(item.text),canSchedule:false,reply:undefined}});
      if(fresh&&epoch===this.epoch&&this.status==='online'){
       const businessBefore=follow.handled?undefined:await getBusiness(this.ctx.storage);let handoff=false;const photos:CatalogPhoto[]=[];let shoppingButtons:{id:string;text:string}[]=[];let reply=follow.handled?follow.reply:await salesReply(this.ctx.storage,item,this.env,photos,(event,code)=>this.log(event,code),fetch,()=>{handoff=true},buttons=>{shoppingButtons=buttons});
       // Final reply guard: catalog misses and FAQ replies can also contain the configured fallback.
       if(reply&&!follow.handled&&!handoff){
        const bot=await this.ctx.storage.get<Bot>('ec:bot');
        const normalize=(v:string)=>v.trim().replace(/\s+/g,' ').toLowerCase();
        const configured=bot?.fallback?.trim();
        if((configured&&normalize(reply)===normalize(configured))||/(?:belum|tidak)\s+(?:diberi|diberikan|memiliki|mempunyai)\s+(?:kewenangan|wewenang|otoritas)|(?:mohon|harap|silakan)\s+tunggu\s+(?:untuk\s+)?(?:dibalas|dijawab|dihubungi)\s+(?:oleh\s+)?(?:admin|cs|customer service)/i.test(reply)){
         const h=await requestHandoff(this.ctx.storage,customerIdOf(item),'fallback');
         handoff=!!h;await this.log(handoff?'handoff_final_reply_opened':'handoff_final_reply_skipped');
         if(h&&h.paused!==false&&!/chatbot (?:sedang )?dijeda sementara/i.test(reply)){reply+='\n\n⏳ *Status: Menunggu Admin*\nChatbot dijeda sementara. Ketik *BOT* untuk kembali.';photos.length=0;shoppingButtons=[];}
        }
       }
       if(handoff)this.track(notifyHandoff(this.ctx.storage,customerIdOf(item),(jid,text)=>epoch===this.epoch?this.sendBusinessNotice(jid,text,'handoff_notice'):Promise.resolve({state:'not_sent',reason:'offline'}),'auto').catch(()=>this.log('handoff_notice_failed')));
       // A human may have taken over during Gemini generation. Recheck before
       // transport; never interrupt explicit invoice/payment/opt-out commands.
       const currentHandoff=reply?await this.ctx.storage.get<Handoff>(key('handoff',customerIdOf(item))):undefined;
       const takeover=currentHandoff?.status==='handling'&&currentHandoff.paused!==false&&!allowedDuringTakeover(item.text);
       const moduleChanged=businessBefore&&!sameBusiness(businessBefore,await getBusiness(this.ctx.storage));
       if(reply&&moduleChanged&&!allowedDuringTakeover(item.text)){await this.log('chatbot_reply_suppressed_module_change')}
       else if(reply&&takeover){await this.log('chatbot_reply_suppressed_takeover')}
       else if(reply&&epoch===this.epoch&&this.status==='online'){
        try{const outcome=await deliverCatalogReply(reply,photos.length>0,()=>this.sendCatalogMedia(sock,jid,photos,epoch),async text=>{if(epoch!==this.epoch||this.status!=='online'||(businessBefore&&!allowedDuringTakeover(item.text)&&!sameBusiness(businessBefore,await getBusiness(this.ctx.storage))))throw Error('offline or module changed');if(shoppingButtons.length){
 let prepared:Awaited<ReturnType<typeof buildShoppingButtons>>|undefined;
 try{prepared=await buildShoppingButtons(text,shoppingButtons)}catch{await this.log('shopping_buttons_prepare_failed')}
 if(prepared){
  if(epoch!==this.epoch||this.status!=='online'||(businessBefore&&!sameBusiness(businessBefore,await getBusiness(this.ctx.storage))))throw Error('offline or module changed');
  await this.trackedSend(sock,jid,'bot',id=>sock.relayMessage(jid,prepared.content,{messageId:id,additionalNodes:[prepared.bizNode]}));return;
 }
}
await this.trackedSend(sock,jid,'bot',async id=>{const msg=await sock.sendMessage(jid,{text},{messageId:id});if(msg?.key.id!==id)throw Error('Message ID mismatch')})});if(outcome==='submitted'&&photos.some(p=>p.more)&&photos.every(p=>!p.detailCaption)){
          try{
           const navigation=await buildShoppingButtons('Masih ada produk lainnya. Pilih tombol berikut atau ketik LANJUT.',[{id:'waec:catalog-next',text:'Produk Berikutnya'},{id:'waec:catalog-category',text:'Pilih Kategori'}]);
           const latestHandoff=await this.ctx.storage.get<Handoff>(key('handoff',customerIdOf(item)));
           if(epoch===this.epoch&&this.status==='online'&&(!businessBefore||sameBusiness(businessBefore,await getBusiness(this.ctx.storage)))&&!(latestHandoff?.status==='handling'&&latestHandoff.paused!==false)){
            await this.trackedSend(sock,jid,'bot',id=>sock.relayMessage(jid,navigation.content,{messageId:id,additionalNodes:[navigation.bizNode]}));
            await this.log('catalog_navigation_submitted');
           }
          }catch{await this.log('catalog_navigation_failed')}
         }await this.log(outcome==='uncertain'?'chatbot_reply_unknown':'chatbot_reply_submitted');await recordCrmOutgoing(this.ctx.storage,customerIdOf(item),'bot',reply,outcome==='uncertain'?'unknown':'submitted',outcome==='text'?'text':'media')}
        catch{await this.log('chatbot_reply_unknown');await recordCrmOutgoing(this.ctx.storage,customerIdOf(item),'bot',reply,'unknown',photos.length?'media':'text')}
       }else if(catalogRequest)await this.log(reply?'catalog_request_offline':'catalog_request_no_reply');
       if(reply&&!moduleChanged&&!takeover&&follow.canSchedule&&epoch===this.epoch)try{await scheduleFollowup(this.ctx.storage,customerIdOf(item))}catch{await this.log('followup_schedule_failed')}
      }else if(catalogRequest)await this.log(fresh?'catalog_request_offline':'catalog_request_stale');
      const outcome=await emitWebhook(incoming,this.env.WEBHOOK_URL,this.env.WEBHOOK_SECRET);
      if(outcome!=='disabled')await this.log('webhook_'+outcome);
      });
     })().catch(async()=>{await this.log(catalogRequest?'catalog_request_failed':'chatbot_processing_failed')}));
    }
   });
   sock.ev.on('lid-mapping.update',mapping=>{
    if(epoch!==this.epoch)return;
    const lid=normalizeLid(mapping.lid),phone=pnFromJid(mapping.pn);
    if(lid&&phone)this.track(this.saveLid(lid,phone,epoch));
   });
   sock.ev.on('messages.update',updates=>{
    if(epoch!==this.epoch)return;
    for(const {key,update} of updates){
     const status=statusFromAck(update.status);
     if(key.fromMe&&key.id&&status)this.track(this.updateDelivery(key.id,status));
    }
   });
   sock.ev.on('message-receipt.update',updates=>{
    if(epoch!==this.epoch)return;
    for(const {key,receipt} of updates){
     const status=statusFromReceipt(receipt);
     if(key.fromMe&&key.id&&status)this.track(this.updateDelivery(key.id,status));
    }
   });
  }catch{
   this.socket=undefined;this.status='error';await this.log('connection_setup_failed');
   await this.scheduleRetry();
  }
 }
 private async recoverHandoffs(epoch:number){
  const online=()=>epoch===this.epoch&&this.status==='online'&&!!this.socket?.ws.isOpen;
  const now=Date.now();
  if(this.noticeRecoveryRunning||!online()||(this.lastHandoffRecoveryAt!==undefined&&now-this.lastHandoffRecoveryAt<60_000))return;
  this.noticeRecoveryRunning=true;this.lastHandoffRecoveryAt=now;this.savings.handoffRecoveryRuns++;
  try{
  try{await recoverHandoffAlerts(this.ctx.storage,(jid,text)=>online()?this.sendBusinessNotice(jid,text,'handoff_notice'):Promise.resolve({state:'not_sent',reason:'offline'}),online,now)}
  catch{await this.log('handoff_recovery_failed')}
  try{const recovered=await recoverOrderNotices(this.ctx.storage,(id,status)=>this.serial(async()=>{
   if(online())await notifyOrder(this.ctx.storage,id,status,(jid,text)=>online()?this.sendBusinessNotice(jid,text,'order_notice'):Promise.resolve({state:'not_sent',reason:'offline'}),true);
  }),online,now);this.savings.orderRecoveryAttempts+=recovered}
  catch{await this.log('order_notice_recovery_failed')}
  }finally{this.noticeRecoveryRunning=false}
 }
 private async trackedSend(sock:WASocket,jid:string,kind:NonNullable<Outgoing['kind']>,send:(id:string)=>Promise<unknown>){
  const id=generateMessageIDV2(sock.user?.id),now=Date.now();
  await this.ctx.storage.transaction(async tx=>{
   const rows=await tx.get<Outgoing[]>('outgoing:v1')??[];
   await tx.put('outgoing:v1',[{id,phone:pnFromJid(jid)??normalizeLid(jid)??'unknown',kind,createdAt:now,updatedAt:now,status:'pending'},...rows].slice(0,50));
  });
  try{
   if(sock!==this.socket||this.status!=='online'||!sock.ws.isOpen)throw Error('Connection changed before send');
   await send(id);await this.updateDelivery(id,'submitted');return id;
  }catch(e){await this.updateDelivery(id,'unknown');throw e}
 }
 private async sendBusinessNotice(jid:string,text:string,event:string):Promise<Awaited<ReturnType<NoticeSender>>>{
  const sock=this.socket;
  if(!sock||this.status!=='online'||!sock.ws.isOpen){await this.log(event+'_offline');return {state:'not_sent',reason:'offline'}}
  if((pnFromJid(jid)&&pnFromJid(jid)===pnFromJid(sock.user?.id))||(normalizeLid(jid)&&normalizeLid(jid)===normalizeLid(sock.user?.id))){await this.log('notice_self_recipient');return {state:'not_sent',reason:'recipient_unavailable'}}
  try{
   const id=await this.trackedSend(sock,jid,'notice',async id=>{const msg=await sock.sendMessage(jid,{text},{messageId:id});if(msg?.key.id!==id)throw Error('Message ID mismatch')});
   await this.log(event+'_submitted');return {state:'submitted',messageId:id};
  }catch{await this.log(event+'_unknown');return {state:'unknown'}}
 }
 private async sendCatalogMedia(sock:WASocket,jid:string,photos:CatalogPhoto[],epoch:number):Promise<MediaOutcome>{
  if(this.mediaBusy){await this.log('catalog_photo_busy');return 'not_sent'}
  this.mediaBusy=true;let attempted=false,submitted=false;
  const online=()=>epoch===this.epoch&&this.status==='online';
  try{
   const items:CarouselItem[]=[];
   for(const choice of photos.slice(0,5)){
    if(!online())return 'not_sent';
    const media=await nextCatalogImage(this.ctx.storage,choice);if(media)items.push({choice,media});
   }
   if(!items.length)return 'not_sent';
   // An image might have been removed after planning. Preserve the full text
   // rather than silently losing a planned item's offer.
   if(items.length!==photos.length)return 'not_sent';
   if(!(await reserveMediaQuota(this.ctx.storage,items.length))){await this.log('catalog_photo_daily_limit');return 'not_sent'}
   if(items.length>=2&&items.every(p=>p.choice.carousel&&p.choice.selectionToken)){
    const {content,bizNode}=await buildCatalogCarousel(items,sock.waUploadToServer,online);
    if(!online()||!correctRevision(items[0].choice,await getBusiness(this.ctx.storage)))return 'not_sent';
    attempted=true;
    await this.trackedSend(sock,jid,'media',id=>sock.relayMessage(jid,content,{messageId:id,additionalNodes:[bizNode]}));
    await this.log('catalog_carousel_submitted');return 'submitted';
   }
   for(const item of items){
    if(!online()||!correctRevision(item.choice,await getBusiness(this.ctx.storage)))return submitted?'submitted':'not_sent';
    if(item.choice.selectionToken){
     const {content,bizNode}=await buildCatalogCard(item,sock.waUploadToServer,online);
     if(!online()||!correctRevision(item.choice,await getBusiness(this.ctx.storage)))return submitted?'submitted':'not_sent';
     attempted=true;
     await this.trackedSend(sock,jid,'media',id=>sock.relayMessage(jid,content,{messageId:id,additionalNodes:[bizNode]}));
     submitted=true;await this.log('catalog_card_submitted');
    }else{
     attempted=true;await this.trackedSend(sock,jid,'media',async id=>{const msg=await sock.sendMessage(jid,item.media,{mediaUploadTimeoutMs:10000,messageId:id});if(msg?.key.id!==id)throw Error('Message ID mismatch')});
     submitted=true;await this.log('catalog_photo_submitted');
    }
   }
   return submitted?'submitted':'not_sent';
  }catch(e){
   const code=(e as {output?:{statusCode?:number}})?.output?.statusCode;
   await this.log(attempted?'catalog_media_uncertain':'catalog_media_prepare_failed',code);
   return attempted?'uncertain':'not_sent';
  }finally{this.mediaBusy=false}
 }
 private async scheduleRetry(){
  if(!(await this.ctx.storage.get<boolean>('enabled')))return;
  this.attempts=await this.ctx.storage.get<number>('attempts')??0;
  if(shouldRetry(this.reason)&&this.attempts>=MAX_RETRIES){
   const cycles=await this.ctx.storage.get<number>('recoveryCycles')??0;
   if(cycles<3){await this.ctx.storage.put('recoveryCycles',cycles+1);await this.ctx.storage.put('attempts',0);this.attempts=0;this.status='retrying';await this.log('recovery_cooldown',this.reason);const due=Date.now()+30*60_000;await this.ctx.storage.put('retryAt',due);await this.ctx.storage.setAlarm(due);return}
  }
  if(!shouldRetry(this.reason)||this.attempts>=MAX_RETRIES){
   this.status='blocked';if(this.reason===401)await this.ctx.storage.put(BLOCKED_CODE,401);await this.log('retry_blocked',this.reason);await this.ctx.storage.put('enabled',false);await this.ctx.storage.delete('retryAt');await this.ctx.storage.deleteAlarm();return;
  }
  this.status='retrying';await this.log('retry_scheduled',this.reason);const due=Date.now()+retryWait(this.attempts++,this.reason);await this.ctx.storage.put({attempts:this.attempts,retryAt:due});await this.ctx.storage.setAlarm(due);
 }
 private async updateDelivery(id:string,next:DeliveryState){
  return this.ctx.storage.transaction(async txn=>{
   const rows=await txn.get<Outgoing[]>('outgoing:v1')??[];
   const row=rows.find(item=>item.id===id);if(!row)return undefined;
   const status=advanceDelivery(row.status,next);
   if(status!==row.status){row.status=status;row.updatedAt=Date.now();await txn.put('outgoing:v1',rows)}
   return status;
  });
 }
 private async saveLid(lid:string,phone:string,epoch=this.epoch){
  await this.ctx.storage.transaction(async tx=>{
   if(epoch!==this.epoch||await tx.get<boolean>(RESET_PENDING))return;
   const key=lidPrefix(await authNamespace(tx))+lid;if(await tx.get(key)!==phone&&epoch===this.epoch)await tx.put(key,phone);
  });
 }
 private async lookupLid(lid:string,sock?:WASocket,epoch=this.epoch){
  const cached=await this.ctx.storage.transaction(async tx=>epoch===this.epoch?tx.get<string>(lidPrefix(await authNamespace(tx))+lid):undefined);if(epoch!==this.epoch)return;if(cached)return cached;
  if(sock)try{
   const phone=pnFromJid(await sock.signalRepository.lidMapping.getPNForLID(lid));
   if(phone&&epoch===this.epoch){await this.saveLid(lid,phone,epoch);return phone}
  }catch{/* no guessed number */}
  return undefined;
 }
 private async watchdog(source:'cron'|'alarm'){
  return this.serial(async()=>{
   const now=Date.now();this.lastWatchdogAt=now;
   if(source==='cron')try{const cleaned=await cleanupRetired(this.ctx.storage,{now});if(cleaned.worked&&!cleaned.cleanupPending)await this.log('session_cleanup_completed')}catch{await this.log('session_cleanup_deferred')}

   const enabled=!!await this.ctx.storage.get<boolean>('enabled');if(!enabled||await this.ctx.storage.get<boolean>(RESET_PENDING)||await this.ctx.storage.get<number>(BLOCKED_CODE)===401)return 'disabled';
   if(this.socket){
    // If the transport has vanished without the expected close event, recover
    // through the same bounded retry policy; a live QR is never recycled.
    const dead=this.socket.ws.isClosed||((this.status==='online'||this.status==='qr')&&!this.socket.ws.isOpen);
    const stuck=this.status==='connecting'&&this.connectingSince!==undefined&&now-this.connectingSince>HANDSHAKE_MS+60000;
    if(dead||stuck){
     const sock=this.socket;++this.epoch;this.socket=undefined;this.connectedSince=undefined;this.connectingSince=undefined;this.qr=undefined;this.reason=undefined;
     try{await sock.destroy()}catch{/* old socket already closed */}
     await this.log(dead?'watchdog_transport_lost':'watchdog_handshake_stuck');await this.scheduleRetry();return 'retrying';
    }
    if(source==='alarm'){
     if(this.connectedSince!==undefined&&now-this.connectedSince>=STABLE_MS&&(this.attempts>0||(await this.ctx.storage.get<number>('recoveryCycles')??0)>0)){
      this.attempts=0;await this.ctx.storage.put({attempts:0,recoveryCycles:0});await this.log('connection_stable');
     }
     await this.ctx.storage.setAlarm(now+WATCHDOG_MS);
    }
    return 'healthy';
   }
   const [retryAt,attempts,cycles,oldAlarmAt]=await Promise.all([this.ctx.storage.get<number>('retryAt'),this.ctx.storage.get<number>('attempts'),this.ctx.storage.get<number>('recoveryCycles'),this.ctx.storage.getAlarm()]);
   this.attempts=attempts??0;
   const decision=recoveryDecision({enabled,hasSocket:false,starting:!!this.starting,retryAt,oldAlarmAt,attempts:this.attempts,cycles:cycles??0,now});
   if(decision==='waiting'){
    this.status='retrying';if(source==='alarm')await this.ctx.storage.setAlarm(retryAt??oldAlarmAt!);return decision;
   }
   if(decision==='retry-limit'){this.reason=undefined;await this.scheduleRetry();return decision}
   if(decision!=='resume')return decision;
   // An unexpected instance restart may not emit connection.close. Count it
   // against the same bounded retry budget, not as an unlimited new attempt.
   if(retryAt===undefined){this.attempts++;await this.ctx.storage.put('attempts',this.attempts)}
   this.reconnectCount++;const total=await this.ctx.storage.get<number>('recoveryTotal')??0;
   await this.ctx.storage.put({recoveryTotal:total+1,lastRecoveryAt:now});
   await this.log('watchdog_recovery_'+source);await this.start();return 'recovering';
  });
 }
 async alarm(){await this.watchdog('alarm')}
 private async followupCron(){
  const epoch=this.epoch,online=()=>epoch===this.epoch&&this.status==='online'&&!!this.socket?.ws.isOpen;
  if(this.followupRunning||!online())return;
  this.followupRunning=true;
  try{await runFollowupTick(this.ctx.storage,(jid,text)=>online()?this.sendBusinessNotice(jid,text,'followup_notice'):Promise.resolve({state:'not_sent',reason:'offline'}),online,(id,work)=>this.conversations.run(id,()=>this.serial(work)))}
  catch{await this.log('followup_run_failed')}
  finally{this.followupRunning=false}
 }
 private async observeHealth(){
  const now=Date.now();
  await this.ctx.storage.transaction(async tx=>{
   const enabled=!!await tx.get<boolean>('enabled');
   const blocked=await tx.get<number>(BLOCKED_CODE)===401||this.status==='blocked';
   const old=await tx.get<HealthHistory>(HEALTH_KEY);
   const next=observeHealth(old,now,blocked?'offline':!enabled?'disabled':this.status==='online'&&this.socket?.ws.isOpen?'online':'offline');
   if(next!==old)await tx.put(HEALTH_KEY,next);
  });
 }
 private async readStatus(){
  const [enabled,retryAt,attempts,recoveryTotal,lastRecoveryAt,blockedCode,resetPending,cleanup]=await Promise.all([this.ctx.storage.get<boolean>('enabled'),this.ctx.storage.get<number>('retryAt'),this.ctx.storage.get<number>('attempts'),this.ctx.storage.get<number>('recoveryTotal'),this.ctx.storage.get<number>('lastRecoveryAt'),this.ctx.storage.get<number>(BLOCKED_CODE),this.ctx.storage.get<boolean>(RESET_PENDING),cleanupStatus(this.ctx.storage)]);
  const loginRequired=blockedCode===401||this.reason===401;
  const status=resetPending?'offline':loginRequired?'blocked':enabled&&!this.socket&&this.status==='offline'?(retryAt&&retryAt>Date.now()?'retrying':'recovering'):this.status;
  return {diagnosticSummary:systemDiagnostics({status,enabled:!!enabled,loginRequired,resetPending:!!resetPending,lastWatchdogAt:this.lastWatchdogAt??null,cleanupPending:cleanup.cleanupPending}),backendVersion:'0.9.7',status,admin:activeAdmin(status,this.socket?.user),loginRequired,resetPending:!!resetPending,...cleanup,qrAvailable:!!this.qr&&!resetPending,reason:loginRequired?401:this.reason,connectedSince:this.connectedSince??null,uptimeSeconds:this.connectedSince!==undefined?Math.max(0,Math.floor((Date.now()-this.connectedSince)/1000)):0,reconnectCount:this.reconnectCount,retryAttempt:attempts??0,lastClosedAt:this.lastClosedAt??null,lastCloseCode:this.lastCloseCode??null,enabled:!!enabled,retryAt:retryAt??null,lastWatchdogAt:this.lastWatchdogAt??null,recoveryTotal:recoveryTotal??0,lastRecoveryAt:lastRecoveryAt??null,runtimeSavings:{...this.savings},...this.healthAndResource(await this.ctx.storage.get<HealthHistory>(HEALTH_KEY))};
 }
 private deliveryView(rows:Outgoing[]){return rows.map(row=>row.status==='pending'&&Date.now()-row.createdAt>120_000?{...row,status:'unknown'}:row)}
 // One-time, explicitly authorized cleanup of the five completed test invoices.
 private testInvoiceCleanupChecked=false;
 private async cleanTestInvoicesOnce(){
  if(this.testInvoiceCleanupChecked)return;
  const marker='ec:maintenance:clear-test-invoices-20261230';
  const expected=new Map<string,number>([
   ['INV-80CBD061B4AA4A76',500000],['INV-EFC364A7231940E7',500000],
   ['INV-A2FEB58A35444F74',299000],['INV-538F317B430E4746',299000],
   ['INV-FD8778DE4EB149C4',299000]
  ]);
  const result=await this.ctx.storage.transaction(async tx=>{
   if(await tx.get(marker))return 'already_checked';
   const indexes=await tx.list<string>({prefix:'ec:invoice-list:',limit:6});
   const rows:Order[]=[];
   // Fail closed if the invoice set changed, including any newly issued invoice.
   if(indexes.size!==expected.size){
    await tx.put(marker,{status:'blocked',reason:'invoice_count_changed',at:Date.now()});return 'blocked';
   }
   for(const [index,id] of indexes){
    const order=await tx.get<Order>(key('order',id));
    const code=order?.invoice?.code;
    if(!order||!code||order.status!=='fulfilled'||expected.get(code)!==order.total||
       await tx.get<string>(key('invoice-code',code))!==id||
       index!==key('invoice-list',String(9_999_999_999_999-order.createdAt).padStart(13,'0')+':'+id)||
       rows.some(row=>row.id===id||row.invoice?.code===code)){
     await tx.put(marker,{status:'blocked',reason:'invoice_mismatch',at:Date.now()});return 'blocked';
    }
    rows.push(order);
   }
   const customers=new Set(rows.map(row=>row.customerId));
   if(customers.size!==1){await tx.put(marker,{status:'blocked',reason:'customer_mismatch',at:Date.now()});return 'blocked'}
   const ids=new Set(rows.map(row=>row.id));
   for(const customer of customers){
    const latest=key('latest-invoice',customer);
    const prior=await tx.get<string>(latest);
    if(prior&&!ids.has(prior)){await tx.put(marker,{status:'blocked',reason:'latest_invoice_changed',at:Date.now()});return 'blocked'}
   }
   for(const [index,id] of indexes){await tx.delete(index);await tx.delete(key('order',id))}
   for(const row of rows)await tx.delete(key('invoice-code',row.invoice!.code));
   for(const customer of customers){
    await tx.delete(key('latest-invoice',customer));
    const hk=key('handoff',customer),handoff=await tx.get<Handoff>(hk);
    if(handoff?.alerts){
     const alerts=handoff.alerts.filter(alert=>!((alert.invoiceCode&&expected.has(alert.invoiceCode))||[...ids].some(id=>alert.id==='order:'+id||alert.id==='payment:'+id)));
     if(alerts.length!==handoff.alerts.length)await tx.put(hk,{...handoff,alerts});
    }
   }
   // Do not restore fulfilled stock, alter CRM stages, or rewind a used sequence.
   await tx.put(marker,{status:'completed',removed:rows.length,at:Date.now()});return 'completed';
  });
  this.testInvoiceCleanupChecked=true;
  if(result!=='already_checked')await this.log('test_invoice_cleanup_'+result);
 }
 async fetch(req:Request){
  const path=new URL(req.url).pathname;
  if(req.method==='POST'&&path==='/__internal/watchdog'){const result=await this.watchdog('cron');try{await this.observeHealth()}catch{await this.log('health_sample_failed')}try{if(await this.ctx.storage.get<boolean>('enabled')&&((await this.ctx.storage.get<{expiryHours?:number}>('ec:payment'))?.expiryHours||await this.ctx.storage.get<boolean>('wa-recovery:expiry-enabled')))await expireInvoicePage(this.ctx.storage)}catch{await this.log('invoice_expiry_scan_failed')}try{await this.cleanTestInvoicesOnce()}catch{await this.log('test_invoice_cleanup_failed')}if(result==='healthy'){if(this.lastHandoffRecoveryAt===undefined||Date.now()-this.lastHandoffRecoveryAt>=10*60_000)await this.recoverHandoffs(this.epoch);await this.followupCron()}return json({result})}
  if(req.method==='GET'&&path==='/status')return json(await this.readStatus());
  if(req.method==='GET'&&path==='/api/v1/overview'){
   const [status,events,messages]=await Promise.all([this.readStatus(),this.ctx.storage.get<Diagnostic[]>('diagnostics'),this.ctx.storage.get<Outgoing[]>('outgoing:v1')]);
   return json({status,events:events??[],messages:this.deliveryView(messages??[])});
  }
  if(req.method==='GET'&&path==='/api/v1/ai/status')return json(await aiStatus(this.ctx.storage,this.env));
  if(req.method==='POST'&&(path==='/api/v1/ai/test'||path==='/api/v1/ai/connectivity')){
   const connectivity=path.endsWith('/connectivity'),label=connectivity?'Koneksi Google':'Tes Gemini',event=connectivity?'ai_connectivity':'ai_test';
   const status=await aiStatus(this.ctx.storage,this.env);
   if(!status.configured)return json({error:'Tambahkan GEMINI_API_KEY sebagai Secret Cloudflare',...status},503);
   if(!(await reserveAI(this.ctx.storage)))return json({error:'Batas AI lokal atau cooldown tercapai',...status},429);
   const bot=connectivity?undefined:await this.ctx.storage.get<Bot>('ec:bot');
   const result=connectivity?await probeGeminiModel(this.env):await converse('Terima kasih, Kak!',this.env,{storeName:bot?.storeName,assistantName:bot?.assistantName,tone:bot?.aiTone,systemPrompt:bot?.aiSystemPrompt,salesInstructions:bot?.aiSalesInstructions,closingInstructions:bot?.aiClosingInstructions});
   if(!result.ok){
    await aiCooldown(this.ctx.storage,result.code);await this.log(event+'_'+result.reason,result.code);
    const details=(result.code?' HTTP '+result.code:'')+('networkKind' in result&&result.networkKind?' '+result.networkKind:'')+(result.elapsedMs!==undefined?' · '+(result.elapsedMs/1000).toFixed(1)+' detik':'');
    return json({error:label+' gagal: '+result.reason+details,providerStatus:result.code??null,elapsedMs:result.elapsedMs??null,...await aiStatus(this.ctx.storage,this.env)},502)
   }
   await this.log(event+'_passed');
   return json({ok:true,reply:'intent' in result?result.intent.reply??'Gemini berhasil merespons JSON.':'Endpoint Google dan model dapat dijangkau.',elapsedMs:result.elapsedMs??null,...await aiStatus(this.ctx.storage,this.env)});
  }
  if(req.method==='POST'&&path==='/api/v1/media/card-probe'){
   try{return json(await probeCard())}catch{await this.log('card_probe_failed');return json({error:'Card runtime probe failed',liveUpload:false},500)}
  }
  if(req.method==='POST'&&path==='/api/v1/media/carousel-probe'){
   try{return json(await probeCarousel())}catch{await this.log('carousel_probe_failed');return json({error:'Carousel runtime probe failed',liveUpload:false},500)}
  }
  if(req.method==='POST'&&path==='/api/v1/media/probe'){
   try{return json(await probeMedia())}catch{await this.log('media_probe_failed');return json({error:'Media runtime probe failed',liveUpload:false},500)}
  }
  const imageRoute=/^\/api\/v1\/products\/([^/]+)\/image$/.exec(path);
  if(imageRoute){
   try{
    const response=await requestImage(req,this.ctx.storage,imageRoute[1]);
    if(req.method==='PUT')await this.log(response.ok?'product_image_saved':'product_image_rejected',response.status);
    return response;
   }catch{await this.log('product_image_storage_failed');return json({error:'Penyimpanan foto gagal. Periksa log diagnostik dan kuota.'},500)}
  }
  if(path.startsWith('/api/v1/followup/')&&['POST','PUT'].includes(req.method)){
   const customer=/^\/api\/v1\/followup\/(?:contacts|schedule|cancel|manual)\/([^/]+)$/.exec(path)?.[1];
   if(customer)return this.conversations.run(customer,()=>this.serial(()=>commerceRequest(req,this.ctx.storage,path.startsWith('/api/v1/followup/manual/')&&this.status==='online'&&this.socket?.ws.isOpen?((jid,text)=>this.sendBusinessNotice(jid,text,'followup_notice')):undefined)));
   return this.serial(()=>commerceRequest(req,this.ctx.storage));
  }
  if(path.startsWith('/api/v1/data/'))return this.serial(async()=>{
   if(req.method!=='GET'&&path!=='/api/v1/data/preview'&&(this.socket||this.starting||this.followupRunning||await this.ctx.storage.get<boolean>('enabled')))return json({error:'Disconnect WhatsApp terlebih dahulu; sesi login tetap tersimpan.'},409);
   return dataManagement(req,this.ctx.storage);
  });
  if(path==='/api/v1/analytics'&&req.method==='GET')return analyticsResponse(req,this.ctx.storage);
  if(path==='/api/v1/business-module'&&req.method==='PUT')return json({error:'Katalog semua jenis selalu aktif. Pilih jenis saat menambah produk.'},409);
  if(path.startsWith('/api/v1/')){
   // Serialize order changes and notification attempts, not unrelated reads.
   if((/^\/api\/v1\/orders\/[^/]+\/(?:status|notify|confirm-notice)$/.test(path)||path==='/api/v1/handoff-settings/test'||/^\/api\/v1\/handoffs\/[^/]+\/(?:takeover|notify|reply)$/.test(path))&&['PUT','POST'].includes(req.method))return this.serial(()=>commerceRequest(req,this.ctx.storage,(jid,text)=>this.sendBusinessNotice(jid,text,path.includes('/handoff')?'handoff_notice':'order_notice')));
   return commerceRequest(req,this.ctx.storage);
  }
  if(req.method==='GET'&&path==='/qr')return json({qr:this.qr??null,status:this.status});
  if(req.method==='GET'&&path==='/qr.svg'){
   if(!this.qr)return json({error:'QR not available'},409);
   return new Response(qrSvg(this.qr),{headers:{'Content-Type':'image/svg+xml','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}});
  }
  if(req.method==='GET'&&path==='/logs')return json({events:await this.ctx.storage.get<Diagnostic[]>('diagnostics')??[]});
  if(req.method==='GET'&&path==='/probe')return this.serial(async()=>{
   if(await this.ctx.storage.get<boolean>(RESET_PENDING))return json({error:'Selesaikan reset sesi terlebih dahulu.'},409);
   const creds=initAuthCreds();const auth=await authStore(this.ctx.storage,count=>{this.savings.authWritesAvoided+=count});
   const first=auth.state.creds.noiseKey.public;const second=(await authStore(this.ctx.storage)).state.creds.noiseKey.public;
   const result={crypto:!!creds.noiseKey.public.length,storage:first.length===second.length&&first.every((v:number,i:number)=>v===second[i])};
   await this.log(result.crypto&&result.storage?'runtime_probe_passed':'runtime_probe_failed');return json(result);
  });
  if(req.method==='POST'&&path==='/session/reset'){
   if(Number(req.headers.get('Content-Length'))>256)return json({error:'Invalid confirmation'},400);
   let body:unknown;try{const raw=await req.text();if(raw.length>256)throw Error();body=JSON.parse(raw)}catch{return json({error:'Invalid confirmation'},400)}
   if(!body||typeof body!=='object'||(body as {confirm?:unknown}).confirm!==RESET_CONFIRMATION)return json({error:'Explicit reset confirmation required'},400);
   return this.serial(async()=>{
    // Require deliberate disconnect to protect an active session.
    if(this.socket||this.starting||await this.ctx.storage.get<boolean>('enabled'))return json({error:'Disconnect terlebih dahulu sebelum reset sesi.'},409);
    try{
     await this.disable();await resetLocalSession(this.ctx.storage);
     this.lastCloseCode=undefined;this.lastClosedAt=undefined;this.connectingSince=undefined;
     await this.log('session_reset_completed');
     let cleanup=await cleanupStatus(this.ctx.storage);
     try{cleanup=await cleanupRetired(this.ctx.storage,{force:true})}catch{await this.log('session_cleanup_deferred')}
     return json({ok:true,resetPending:false,status:'offline',...cleanup});
    }catch{await this.log('session_reset_failed');return json({error:'Reset belum selesai. Ulangi Reset Session sebelum Connect.'},500)}
   });
  }
  if(req.method==='POST'&&path==='/start'){
   return this.serial(async()=>{
    if(await this.ctx.storage.get<boolean>(RESET_PENDING)||await this.ctx.storage.get<number>(BLOCKED_CODE)===401)return json({error:'Login ulang diperlukan. Reset Session terlebih dahulu.'},409);
    await this.enable();return json({status:this.status},202);
   });
  }
  if(req.method==='POST'&&path==='/stop'){
   await this.serial(()=>this.disable());return json({status:this.status});
  }
  if(req.method==='POST'&&path==='/reconnect'){
   return this.serial(async()=>{
    if(await this.ctx.storage.get<boolean>(RESET_PENDING)||await this.ctx.storage.get<number>(BLOCKED_CODE)===401)return json({error:'Login ulang diperlukan. Reset Session terlebih dahulu.'},409);
    await this.disable();await this.log('reconnect_requested');await this.enable();return json({status:this.status},202);
   });
  }
  if(req.method==='GET'&&path==='/inbox'){
   const messages=await this.ctx.storage.list<InboxMessage>({prefix:'msg:',limit:100});
   const items=await Promise.all([...messages.values()].map(async m=>{
    const lid=m.lid??normalizeLid(m.jid);
    const phone=lid?await this.lookupLid(lid,this.socket)??m.phone:pnFromJid(m.jid);
    return {...m,lid,phone};
   }));
   return json({messages:items});
  }
  if(req.method==='GET'&&path==='/delivery'){
   const rows=await this.ctx.storage.get<Outgoing[]>('outgoing:v1')??[];
   return json({messages:this.deliveryView(rows)});
  }
  if(req.method==='POST'&&path==='/send'){
   if(this.status!=='online'||!this.socket)return json({error:'Not connected'},409);
   let body:any;try{body=await req.json()}catch{return json({error:'Invalid JSON'},400)}
   if(!validPhone(body?.phone)||!validText(body?.text))return json({error:'Invalid phone/text'},400);
   const sock=this.socket;if(!sock||this.status!=='online')return json({error:'Not connected'},409);
   const id=generateMessageIDV2(sock.user?.id);
   const now=Date.now();
   await this.ctx.storage.transaction(async txn=>{
    const rows=await txn.get<Outgoing[]>('outgoing:v1')??[];
    await txn.put('outgoing:v1',[{id,phone:body.phone,createdAt:now,updatedAt:now,status:'pending'},...rows].slice(0,50));
   });
   try{
    const msg=await sock.sendMessage(body.phone+'@s.whatsapp.net',{text:body.text},{messageId:id});
    if(msg?.key.id!==id)throw Error('Message ID mismatch');
    const status=await this.updateDelivery(id,'submitted');
    await this.log('test_message_submitted');return json({submitted:true,id,status,delivered:['delivered','read','played'].includes(status??'')});
   }catch{await this.updateDelivery(id,'unknown');await this.log('test_message_failed');return json({error:'Send outcome unknown; verify before retry',id},502)}
  }
  return json({error:'Not found'},404);
 }
}
