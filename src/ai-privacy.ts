// Consent for synthetic style selection, not consent to send personal data.
import {key,type DB} from './commerce.ts';
export const AI_PRIVACY_VERSION=1;
const NOTICE_TTL=10*60_000,CONSENT_TTL=30*24*60*60_000;
type Consent={version:number;status:'notice'|'granted'|'revoked';at:number};
const k=(id:string)=>key('ai-consent',id);
export function aiConsentCommand(text:unknown){
 if(typeof text!=='string')return;
 switch(text.normalize('NFKC').trim().toUpperCase()){
 case 'PRIVASI AI':return 'notice';
 case 'SETUJU AI':return 'grant';
 case 'STOP AI':return 'stop';
 }
}
function valid(c:Consent|undefined,now:number){return !!c&&c.version===AI_PRIVACY_VERSION&&Number.isSafeInteger(c.at)&&c.at>=0&&c.at<=now}
export async function hasAIConsent(db:DB,id:string,now=Date.now()){
 const c=await db.get<Consent>(k(id));return valid(c,now)&&c!.status==='granted'&&now-c!.at<CONSENT_TTL;
}
export async function handleAIConsent(db:DB,id:string,command:NonNullable<ReturnType<typeof aiConsentCommand>>,available:boolean,now=Date.now()){
 return db.transaction(async tx=>{
  const old=await tx.get<Consent>(k(id));
  if(command==='stop'){
   if(!valid(old,now)||old!.status!=='revoked')await tx.put(k(id),{version:AI_PRIVACY_VERSION,status:'revoked',at:now} satisfies Consent);
   return 'AI eksternal dinonaktifkan untuk chat ini. Katalog, FAQ, transaksi dan bantuan admin tetap tersedia secara lokal.';
  }
  if(!available)return 'AI eksternal belum tersedia. Layanan lokal tetap berjalan.';
  if(command==='notice'){
   if(!(valid(old,now)&&old!.status==='granted'&&now-old!.at<CONSENT_TTL)&&!(valid(old,now)&&old!.status==='notice'&&now-old!.at<NOTICE_TTL))await tx.put(k(id),{version:AI_PRIVACY_VERSION,status:'notice',at:now} satisfies Consent);
   return 'Gemini Free hanya memilih gaya dari tema sintetis. Isi chat, identitas, riwayat dan data bisnis tidak dikirim. Google dapat menggunakan permintaan Free untuk peningkatan layanan. Pilihan ini opsional; layanan lokal selalu tersedia. Ketik SETUJU AI dalam 10 menit untuk mengizinkan selama 30 hari. Ketik STOP AI kapan saja.';
  }
  if(valid(old,now)&&old!.status==='granted'&&now-old!.at<CONSENT_TTL)return 'Persetujuan AI masih aktif. Ketik STOP AI kapan saja.';
  if(!valid(old,now)||old!.status!=='notice'||now-old!.at>=NOTICE_TTL)return 'Baca pemberitahuan dahulu dengan mengetik PRIVASI AI.';
  await tx.put(k(id),{version:AI_PRIVACY_VERSION,status:'granted',at:now} satisfies Consent);
  return 'Persetujuan AI aktif selama 30 hari. Hanya tema sintetis dipakai; ketik STOP AI kapan saja.';
 });
}
