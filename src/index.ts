import makeWASocket,{initAuthCreds,type WASocket} from '@whiskeysockets/baileys';
import pino from 'pino';
import {authStore} from './auth.ts';
import {retryDelay,shouldRetry,validPhone,validText} from './policy.ts';
interface Env {SESSION:DurableObjectNamespace; API_TOKEN?:string}
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
type Status='offline'|'connecting'|'qr'|'online'|'retrying'|'blocked'|'error';
export default {
 async fetch(req:Request,env:Env){
  const url=new URL(req.url);
  if(url.pathname==='/health'&&req.method==='GET')return json({ok:true,version:'0.1.0',experimental:true});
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
 constructor(private ctx:DurableObjectState,private env:Env){}
 private track(task:Promise<unknown>){
  this.ctx.waitUntil(task.catch(()=>{this.status='error'}));
 }
 private async start(){
  if(this.starting)return this.starting;
  if(this.socket)return;
  this.starting=this.connect().finally(()=>{this.starting=undefined});
  return this.starting;
 }
 private async connect(){
  const epoch=++this.epoch;
  this.status='connecting';this.qr=undefined;
  try{
   const auth=await authStore(this.ctx.storage);
   if(epoch!==this.epoch)return;
   const sock=makeWASocket({auth:auth.state,logger:pino({level:'silent'}),markOnlineOnConnect:false,connectTimeoutMs:20000,defaultQueryTimeoutMs:20000,syncFullHistory:false});
   this.socket=sock;
   sock.ev.on('creds.update',()=>{if(epoch===this.epoch)this.track(auth.save())});
   sock.ev.on('connection.update',update=>{
    if(epoch!==this.epoch)return;
    if(update.qr){this.qr=update.qr;this.status='qr'}
    if(update.connection==='open'){this.status='online';this.qr=undefined;this.attempts=0;this.reason=undefined;this.track(this.ctx.storage.put('attempts',0))}
    if(update.connection==='close'){
     this.socket=undefined;this.qr=undefined;
     const error=update.lastDisconnect?.error as {output?:{statusCode?:number}}|undefined;
     this.reason=error?.output?.statusCode;
     this.track(this.scheduleRetry());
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
   // Watchdog to recover from eviction; one alarm per 15 minutes.
   await this.ctx.storage.setAlarm(Date.now()+15*60_000);
  }catch{
   this.socket=undefined;this.status='error';
   await this.scheduleRetry();
  }
 }
 private async scheduleRetry(){
  if(!(await this.ctx.storage.get<boolean>('enabled')))return;
  this.attempts=await this.ctx.storage.get<number>('attempts')??0;
  if(!shouldRetry(this.reason)||this.attempts>=6){
   this.status='blocked';await this.ctx.storage.put('enabled',false);await this.ctx.storage.deleteAlarm();return;
  }
  this.status='retrying';await this.ctx.storage.put('attempts',this.attempts+1);await this.ctx.storage.setAlarm(Date.now()+retryDelay(this.attempts++));
 }
 async alarm(){
  if(!(await this.ctx.storage.get<boolean>('enabled')))return;
  if(!this.socket)await this.start();
  else await this.ctx.storage.setAlarm(Date.now()+15*60_000);
 }
 async fetch(req:Request){
  const path=new URL(req.url).pathname;
  if(req.method==='GET'&&path==='/status')return json({status:this.status,qrAvailable:!!this.qr,reason:this.reason,enabled:!!await this.ctx.storage.get('enabled')});
  if(req.method==='GET'&&path==='/qr')return json({qr:this.qr??null,status:this.status});
  if(req.method==='GET'&&path==='/probe'){
   const creds=initAuthCreds();const auth=await authStore(this.ctx.storage);
   const first=auth.state.creds.noiseKey.public;const second=(await authStore(this.ctx.storage)).state.creds.noiseKey.public;
   return json({crypto:!!creds.noiseKey.public.length,storage:first.length===second.length&&first.every((v:number,i:number)=>v===second[i])});
  }
  if(req.method==='POST'&&path==='/start'){
   this.attempts=0;this.reason=undefined;await this.ctx.storage.put('attempts',0);await this.ctx.storage.put('enabled',true);await this.start();return json({status:this.status},202);
  }
  if(req.method==='POST'&&path==='/stop'){
   ++this.epoch;await this.ctx.storage.put('enabled',false);await this.ctx.storage.deleteAlarm();
   const sock=this.socket;this.socket=undefined;this.qr=undefined;this.status='offline';
   if(sock)await sock.destroy();return json({status:this.status});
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
    return json({submitted:true,id:msg?.key.id??null,delivered:false});
   }catch{return json({error:'Send failed; verify before retry'},502)}
  }
  return json({error:'Not found'},404);
 }
}
