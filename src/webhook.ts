import type {CommerceEvent} from './commerce.ts';
// Runtime secrets only; never accept arbitrary callback destinations in an API body.
export async function emitWebhook(event:CommerceEvent,url?:string,secret?:string,request=fetch){
 if(!url||!secret)return 'disabled';
 if(secret.length<32)return 'invalid';
 let dest:URL;try{dest=new URL(url)}catch{return 'invalid'}
 if(dest.protocol!=='https:'||dest.username||dest.password||dest.hash)return 'invalid';
 const body=JSON.stringify(event),timestamp=String(Math.floor(Date.now()/1000));
 const encoder=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const mac=await crypto.subtle.sign('HMAC',key,encoder.encode(timestamp+'.'+body));
 const signature=[...new Uint8Array(mac)].map(x=>x.toString(16).padStart(2,'0')).join('');
 try{
  const response=await request(dest,{method:'POST',headers:{'Content-Type':'application/json','X-WA-Event-ID':event.id,'X-WA-Timestamp':timestamp,'X-WA-Signature':'sha256='+signature},body,redirect:'manual',signal:AbortSignal.timeout(5000)});
  await response.body?.cancel();return response.ok?'accepted':'failed';
 }catch{return 'failed'}
}
