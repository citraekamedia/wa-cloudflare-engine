import makeWASocket,{initAuthCreds,generateMessageIDV2,type WASocket} from '@whiskeysockets/baileys';
import pino from 'pino';
import {dashboardResponse} from './dashboard.ts';
import {qrSvg} from './qr.ts';
import {authStore} from './auth.ts';
import {shouldRetry,validPhone,validText} from './policy.ts';
import {STABLE_MS,HANDSHAKE_MS,WATCHDOG_MS,MAX_RETRIES,retryWait,advanceDelivery,statusFromAck,statusFromReceipt,pnFromJid,normalizeLid,type Outgoing,type DeliveryState} from './stability.ts';
import {commerceRequest,captureIncoming,type Incoming as InboxMessage} from './commerce.ts';
import {emitWebhook} from './webhook.ts';
import {salesReply} from './sales.ts';
interface Env {SESSION:DurableObjectNamespace; API_TOKEN?:string; WEBHOOK_URL?:string; WEBHOOK_SECRET?:string; GEMINI_API_KEY?:string; GEMINI_MODEL?:string}
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
type Diagnostic={at:number;event:string;code?:number};
type Status='offline'|'connecting'|'qr'|'online'|'retrying'|'blocked'|'error';
export default {
 async fetch(req:Request,env:Env){
  const url=new URL(req.url);
  if(url.pathname==='/health'&&req.method==='GET')return json({ok:true,version:'0.3.2',experimental:true});
  if(req.method==='GET'){const asset=dashboardResponse(url.pathname);if(asset)return asset;}
  if(!env.API_TOKEN||env.API_TOKEN.length<32)return json({error:'Configure API_TOKEN (min 32 chars)'},503);
  if(req.headers.get('Authorization')!=='Bearer '+env.API_TOKEN)return json({error:'Unauthorized'},401);
  return env.SESSION.get(env.SESSION.idFromName('single-session')).fetch(req);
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
 private operation:Promise<unknown>=Promise.resolve();
 constructor(private ctx:DurableObjectState,private env:Env){}
 private track(task:Promise<unknown>){
  this.ctx.waitUntil(task.catch(()=>{this.status='error'}));
 }
 private serial<T>(work:()=>Promise<T>):Promise<T>{
  const result=this.operation.then(work,work);this.operation=result.catch(()=>{});return result;
 }
 private async log(event:string,code?:number){
  try{await this.ctx.storage.transaction(async txn=>{
   const events=await txn.get<Diagnostic[]>('diagnostics')??[];
   events.unshift({at:Date.now(),event,...(typeof code==='number'&&Number.isFinite(code)?{code}:{})});
   await txn.put('diagnostics',events.slice(0,40));
  })}catch{/* Diagnostics may not interrupt connection. */}
 }
 private async enable(){
  if(this.socket||this.starting)return;
  this.attempts=0;this.reason=undefined;await this.ctx.storage.put('attempts',0);await this.ctx.storage.put('recoveryCycles',0);
  await this.ctx.storage.put('enabled',true);await this.log('connect_requested');await this.start();
 }
 private async disable(){
  ++this.epoch;await this.ctx.storage.put('enabled',false);await this.ctx.storage.deleteAlarm();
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
  this.status='connecting';this.qr=undefined;this.connectedSince=undefined;this.attempts=await this.ctx.storage.get<number>('attempts')??0;await this.log('connecting');
  try{
   const auth=await authStore(this.ctx.storage);
   if(epoch!==this.epoch)return;
   await this.ctx.storage.setAlarm(Date.now()+STABLE_MS);
   const sock=makeWASocket({auth:auth.state,logger:pino({level:'silent'}),markOnlineOnConnect:false,connectTimeoutMs:HANDSHAKE_MS,defaultQueryTimeoutMs:45000,keepAliveIntervalMs:25000,syncFullHistory:false});
   this.socket=sock;
   sock.ws.on('close',(code:unknown)=>{if(epoch===this.epoch)this.track(this.log('transport_closed',typeof code==='number'?code:undefined))});
   sock.ws.on('error',()=>{if(epoch===this.epoch)this.track(this.log('transport_error'))});
   sock.ev.on('creds.update',()=>{if(epoch===this.epoch)this.track(auth.save())});
   sock.ev.on('connection.update',update=>{
    if(epoch!==this.epoch)return;
    if(update.qr){const first=this.status!=='qr';this.qr=update.qr;this.status='qr';if(first)this.track(this.log('qr_available'))}
    if(update.connection==='open'){this.status='online';this.qr=undefined;this.connectedSince=Date.now();this.reason=undefined;this.track(this.log('connected'));this.track(this.serial(async()=>{if(epoch===this.epoch&&this.status==='online')await this.ctx.storage.setAlarm(Date.now()+STABLE_MS)}))}
    if(update.connection==='close'){
     this.socket=undefined;this.qr=undefined;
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
     const text=m.message?.conversation??m.message?.extendedTextMessage?.text;
     if(typeof text!=='string')continue;
     const item:InboxMessage={id:m.key.id,jid,text:text.slice(0,2000),receivedAt:Date.now()};
     const lid=normalizeLid(jid)??normalizeLid(m.key.remoteJidAlt);
     const phone=pnFromJid(jid)??pnFromJid(m.key.remoteJidAlt);
     this.track((async()=>{
      if(lid&&phone)await this.saveLid(lid,phone);
      if(lid)item.lid=lid;
      const resolved=phone??(lid?await this.lookupLid(lid,sock):undefined);
      if(resolved)item.phone=resolved;
      const incoming=await captureIncoming(this.ctx.storage,item);
      if(!incoming)return;
      const stamp=Number(m.messageTimestamp);
      const fresh=Number.isFinite(stamp)&&Math.abs(Date.now()-stamp*1000)<5*60_000;
      if(fresh&&epoch===this.epoch&&this.status==='online'){
       const reply=await salesReply(this.ctx.storage,item,this.env);
       if(reply&&epoch===this.epoch&&this.status==='online'){
        try{await sock.sendMessage(jid,{text:reply});await this.log('chatbot_reply_submitted')}
        catch{await this.log('chatbot_reply_unknown')}
       }
      }
      const outcome=await emitWebhook(incoming,this.env.WEBHOOK_URL,this.env.WEBHOOK_SECRET);
      if(outcome!=='disabled')await this.log('webhook_'+outcome);
     })());
    }
   });
   sock.ev.on('lid-mapping.update',mapping=>{
    if(epoch!==this.epoch)return;
    const lid=normalizeLid(mapping.lid),phone=pnFromJid(mapping.pn);
    if(lid&&phone)this.track(this.saveLid(lid,phone));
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
 private async scheduleRetry(){
  if(!(await this.ctx.storage.get<boolean>('enabled')))return;
  this.attempts=await this.ctx.storage.get<number>('attempts')??0;
  if(shouldRetry(this.reason)&&this.attempts>=MAX_RETRIES){
   const cycles=await this.ctx.storage.get<number>('recoveryCycles')??0;
   if(cycles<3){await this.ctx.storage.put('recoveryCycles',cycles+1);await this.ctx.storage.put('attempts',0);this.attempts=0;this.status='retrying';await this.log('recovery_cooldown',this.reason);await this.ctx.storage.setAlarm(Date.now()+30*60_000);return}
  }
  if(!shouldRetry(this.reason)||this.attempts>=MAX_RETRIES){
   this.status='blocked';await this.log('retry_blocked',this.reason);await this.ctx.storage.put('enabled',false);await this.ctx.storage.deleteAlarm();return;
  }
  this.status='retrying';await this.log('retry_scheduled',this.reason);await this.ctx.storage.put('attempts',this.attempts+1);await this.ctx.storage.setAlarm(Date.now()+retryWait(this.attempts++,this.reason));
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
 private async saveLid(lid:string,phone:string){
  if(await this.ctx.storage.get('lid:'+lid)!==phone)await this.ctx.storage.put('lid:'+lid,phone);
 }
 private async lookupLid(lid:string,sock?:WASocket){
  const cached=await this.ctx.storage.get<string>('lid:'+lid);if(cached)return cached;
  if(sock)try{
   const phone=pnFromJid(await sock.signalRepository.lidMapping.getPNForLID(lid));
   if(phone){await this.saveLid(lid,phone);return phone}
  }catch{/* no guessed number */}
  return undefined;
 }
 async alarm(){
  await this.serial(async()=>{
   if(!(await this.ctx.storage.get<boolean>('enabled')))return;
   if(!this.socket){this.reconnectCount++;await this.start();}
   else {
    if(this.connectedSince!==undefined&&Date.now()-this.connectedSince>=STABLE_MS&&(this.attempts>0||(await this.ctx.storage.get<number>('recoveryCycles')??0)>0)){
     this.attempts=0;await this.ctx.storage.put('attempts',0);await this.ctx.storage.put('recoveryCycles',0);await this.log('connection_stable');
    }
    await this.ctx.storage.setAlarm(Date.now()+WATCHDOG_MS);
   }
  });
 }
 private async readStatus(){return {backendVersion:'0.3.2',status:this.status,qrAvailable:!!this.qr,reason:this.reason,connectedSince:this.connectedSince??null,uptimeSeconds:this.connectedSince!==undefined?Math.max(0,Math.floor((Date.now()-this.connectedSince)/1000)):0,reconnectCount:this.reconnectCount,retryAttempt:this.attempts,lastClosedAt:this.lastClosedAt??null,lastCloseCode:this.lastCloseCode??null,enabled:!!await this.ctx.storage.get('enabled')};}
 private deliveryView(rows:Outgoing[]){return rows.map(row=>row.status==='pending'&&Date.now()-row.createdAt>120_000?{...row,status:'unknown'}:row)}
 async fetch(req:Request){
  const path=new URL(req.url).pathname;
  if(req.method==='GET'&&path==='/status')return json(await this.readStatus());
  if(req.method==='GET'&&path==='/api/v1/overview'){
   const [status,events,messages]=await Promise.all([this.readStatus(),this.ctx.storage.get<Diagnostic[]>('diagnostics'),this.ctx.storage.get<Outgoing[]>('outgoing:v1')]);
   return json({status,events:events??[],messages:this.deliveryView(messages??[])});
  }
  if(path.startsWith('/api/v1/'))return commerceRequest(req,this.ctx.storage);
  if(req.method==='GET'&&path==='/qr')return json({qr:this.qr??null,status:this.status});
  if(req.method==='GET'&&path==='/qr.svg'){
   if(!this.qr)return json({error:'QR not available'},409);
   return new Response(qrSvg(this.qr),{headers:{'Content-Type':'image/svg+xml','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}});
  }
  if(req.method==='GET'&&path==='/logs')return json({events:await this.ctx.storage.get<Diagnostic[]>('diagnostics')??[]});
  if(req.method==='GET'&&path==='/probe')return this.serial(async()=>{
   const creds=initAuthCreds();const auth=await authStore(this.ctx.storage);
   const first=auth.state.creds.noiseKey.public;const second=(await authStore(this.ctx.storage)).state.creds.noiseKey.public;
   const result={crypto:!!creds.noiseKey.public.length,storage:first.length===second.length&&first.every((v:number,i:number)=>v===second[i])};
   await this.log(result.crypto&&result.storage?'runtime_probe_passed':'runtime_probe_failed');return json(result);
  });
  if(req.method==='POST'&&path==='/start'){
   await this.serial(()=>this.enable());return json({status:this.status},202);
  }
  if(req.method==='POST'&&path==='/stop'){
   await this.serial(()=>this.disable());return json({status:this.status});
  }
  if(req.method==='POST'&&path==='/reconnect'){
   await this.serial(async()=>{await this.disable();await this.log('reconnect_requested');await this.enable()});return json({status:this.status},202);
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
