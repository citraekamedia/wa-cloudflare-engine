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
export function catalogButtonText(message:WAMessageContent|null|undefined){
 const content=unwrap(message);
 const legacy=content?.buttonsResponseMessage?.selectedButtonId??content?.templateButtonReplyMessage?.selectedId??content?.listResponseMessage?.singleSelectReply?.selectedRowId;
 if(typeof legacy==='string'&&parseCatalogAction(legacy))return legacy;
 const params=content?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
 if(typeof params!=='string'||params.length>2048)return;
 try{
  const {id}=JSON.parse(params)??{};
  if(typeof id==='string'&&parseCatalogAction(id))return id;
 }catch{/* malformed interactive response is ignored */}
}
export function incomingText(message:WAMessageContent|null|undefined){
 const content=unwrap(message);
 const text=content?.conversation??content?.extendedTextMessage?.text;
 if(typeof text==='string'&&text.trim())return text;
 return catalogButtonText(content);
}
export function isCatalogRequest(text:string){
 return /^(?:katalog(?:\s+(?:foto|teks))?|catalog|kategori(?:\s+.+)?|lanjut|lihat lainnya|produk berikutnya|produk|lihat\s+katalog|(?:foto|detail|cari)\s+.+|waec:.*)$/i.test(text.trim());
}
