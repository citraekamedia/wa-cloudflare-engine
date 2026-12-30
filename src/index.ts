import makeWASocket,{initAuthCreds,type WASocket} from '@whiskeysockets/baileys';
import pino from 'pino';
import {dashboardResponse} from './dashboard.ts';
import {qrSvg} from './qr.ts';
import {authStore} from './auth.ts';
import {retryDelay,shouldRetry,validPhone,validText} from './policy.ts';
interface Env {SESSION:DurableObjectNamespace; API_TOKEN?:string}
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
type Diagnostic={at:number;event:string;code?:number};
type Status='offline'|'connecting'|'qr'|'online'|'retrying'|'blocked'|'error';
export default {
 async fetch(req:Request,env:Env){
  const url=new URL(req.url);
  if(url.pathname==='/health'&&req.method==='GET')return json({ok:true,version:'0.2.0',experimental:true});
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
  this.attempts=0;this.reason=undefined;await this.ctx.storage.put('attempts',0);
  await this.ctx.storage.put('enabled',true);await this.log('connect_requested');await this.start();
 }
 private async disable(){
  ++this.epoch;await this.ctx.storage.put('enabled',false);await this.ctx.storage.deleteAlarm();
  const sock=this.socket;this.socket=undefined;this.qr=undefined;this.status='offline';this.reason=undefined;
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
  this.status='connecting';this.qr=undefined;await this.log('connecting');
  try{
   const auth=await authStore(this.ctx.storage);
   if(epoch!==this.epoch)return;
   await this.ctx.storage.setAlarm(Date.now()+15*60_000);
   const sock=makeWASocket({auth:auth.state,logger:pino({level:'silent'}),markOnlineOnConnect:false,connectTimeoutMs:20000,defaultQueryTimeoutMs:20000,syncFullHistory:false});
   this.socket=sock;
   sock.ev.on('creds.update',()=>{if(epoch===this.epoch)this.track(auth.save())});
   sock.ev.on('connection.update',update=>{
    if(epoch!==this.epoch)return;
    if(update.qr){const first=this.status!=='qr';this.qr=update.qr;this.status='qr';if(first)this.track(this.log('qr_available'))}
    if(update.connection==='open'){this.status='online';this.qr=undefined;this.attempts=0;this.reason=undefined;this.track(this.ctx.storage.put('attempts',0));this.track(this.log('connected'))}
    if(update.connection==='close'){
     this.socket=undefined;this.qr=undefined;
     const error=update.lastDisconnect?.error as {output?:{statusCode?:number}}|undefined;
     this.reason=error?.output?.statusCode;this.track(this.log('connection_closed',this.reason));
     this.track(this.serial(async()=>{if(epoch===this.epoch)await this.scheduleRetry()}));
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
     this.track(this.ctx.storage.put('msg:'+encodeURIComponent(jid)+':'+encodeURIComponent(m.key.id),{id:m.key.id,jid,text:text.slice(0,2000),receivedAt:Date.now()}));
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
  if(!shouldRetry(this.reason)||this.attempts>=6){
   this.status='blocked';await this.log('retry_blocked',this.reason);await this.ctx.storage.put('enabled',false);await this.ctx.storage.deleteAlarm();return;
  }
  this.status='retrying';await this.log('retry_scheduled',this.reason);await this.ctx.storage.put('attempts',this.attempts+1);await this.ctx.storage.setAlarm(Date.now()+retryDelay(this.attempts++));
 }
 async alarm(){
  await this.serial(async()=>{
   if(!(await this.ctx.storage.get<boolean>('enabled')))return;
   if(!this.socket)await this.start();
   else await this.ctx.storage.setAlarm(Date.now()+15*60_000);
  });
 }
 async fetch(req:Request){
  const path=new URL(req.url).pathname;
  if(req.method==='GET'&&path==='/status')return json({status:this.status,qrAvailable:!!this.qr,reason:this.reason,enabled:!!await this.ctx.storage.get('enabled')});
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
   const messages=await this.ctx.storage.list({prefix:'msg:',limit:100});return json({messages:[...messages.values()]});
  }
  if(req.method==='POST'&&path==='/send'){
   if(this.status!=='online'||!this.socket)return json({error:'Not connected'},409);
   let body:any;try{body=await req.json()}catch{return json({error:'Invalid JSON'},400)}
   if(!validPhone(body?.phone)||!validText(body?.text))return json({error:'Invalid phone/text'},400);
   try{
    const msg=await this.socket.sendMessage(body.phone+'@s.whatsapp.net',{text:body.text});
    await this.log('test_message_submitted');return json({submitted:true,id:msg?.key.id??null,delivered:false});
   }catch{await this.log('test_message_failed');return json({error:'Send failed; verify before retry'},502)}
  }
  return json({error:'Not found'},404);
 }
}
