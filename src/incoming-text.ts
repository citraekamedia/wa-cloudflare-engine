// Keep regular text independent of experimental interactive payload parsing.
import type {WAMessageContent} from '@whiskeysockets/baileys';
import {parseCatalogAction} from './catalog-action.ts';
function unwrap(content:WAMessageContent|null|undefined){
 for(let i=0;i<5&&content;i++){
  const inner=content.ephemeralMessage?.message??content.viewOnceMessage?.message??content.viewOnceMessageV2?.message;
  if(!inner)break;
  content=inner;
 }
 return content;
}
function commerceButtonText(id:unknown):string|undefined{
 if(typeof id!=='string')return;
 const confirm=/^waec:confirm:([a-f0-9]{8})$/.exec(id);
 if(confirm)return 'KONFIRMASI '+confirm[1];
 if(id==='waec:catalog')return 'KATALOG';
 if(id==='waec:catalog-next')return 'LANJUT';
 if(id==='waec:catalog-category')return 'KATEGORI';
 if(id==='waec:cart')return 'KERANJANG';
 if(id==='waec:continue')return 'BELANJA LAGI';
 if(id==='waec:checkout')return 'CHECKOUT';
 if(id==='waec:shipping:delivery')return 'PILIH PENGIRIMAN BAYAR SEKALIAN ONGKIR';
 if(id==='waec:shipping:cod')return 'PILIH PENGIRIMAN ONGKIR BAYAR DI TEMPAT';
 if(id==='waec:shipping:pickup')return 'PILIH PENGIRIMAN AMBIL SENDIRI';
 const nav=/^waec:(back|cancel):([a-f0-9]{8})$/.exec(id);
 if(nav)return (nav[1]==='back'?'KEMBALI KE KERANJANG ':'BATALKAN CHECKOUT ')+nav[2];
 // Cancellation/back from an old interactive message must not cancel a new quote.
}
export function catalogButtonText(message:WAMessageContent|null|undefined){
 const content=unwrap(message);
 const legacy=content?.buttonsResponseMessage?.selectedButtonId??content?.templateButtonReplyMessage?.selectedId??content?.listResponseMessage?.singleSelectReply?.selectedRowId;
 if(typeof legacy==='string'&&parseCatalogAction(legacy))return legacy;
 const command=commerceButtonText(legacy);if(command)return command;
 const params=content?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
 if(typeof params!=='string'||params.length>2048)return;
 try{
  const {id}=JSON.parse(params)??{};
  if(typeof id==='string'&&parseCatalogAction(id))return id;
  return commerceButtonText(id);
 }catch{/* malformed interactive response is ignored */}
}
export function incomingText(message:WAMessageContent|null|undefined){
 const content=unwrap(message);
 const text=content?.conversation??content?.extendedTextMessage?.text;
 if(typeof text==='string'&&text.trim())return text;
 return catalogButtonText(content);
}
// Recognize a private user reply without downloading or storing attachments.
export function incomingMediaActivity(message:WAMessageContent|null|undefined){
 const c=unwrap(message);if(!c)return false;
 return !!(c.imageMessage||c.videoMessage||c.audioMessage||c.documentMessage||c.stickerMessage||c.contactMessage||c.contactsArrayMessage||c.locationMessage||c.liveLocationMessage||c.reactionMessage||c.buttonsResponseMessage||c.templateButtonReplyMessage||c.listResponseMessage||c.interactiveResponseMessage);
}
export function incomingMediaCaption(message:WAMessageContent|null|undefined){
 const c=unwrap(message);return c?.imageMessage?.caption??c?.videoMessage?.caption??c?.documentMessage?.caption;
}
export function isCatalogRequest(text:string){
 return /^(?:katalog(?:\s+(?:foto|teks))?|catalog|kategori(?:\s+.+)?|lanjut|belanja lagi|lihat lainnya|produk berikutnya|produk|lihat\s+katalog|(?:foto|detail|cari)\s+.+|waec:.*)$/i.test(text.trim());
}
