import {prepareWAMessageMedia,proto} from '@whiskeysockets/baileys';
import {Buffer} from 'node:buffer';
import {promises as fs} from 'node:fs';
export const MEDIA_FIXTURE='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDnKKKK5j5M/9k=';
// Synthetic fixture, real Baileys encryption and message encoding, mock uploader.
// No socket, no network, no customer data.
export async function probeMedia(){
 const image=Buffer.from(MEDIA_FIXTURE,'base64');let uploaded=false;
 const msg=await prepareWAMessageMedia({image,jpegThumbnail:image,width:16,height:16,mimetype:'image/jpeg',caption:'Runtime test'},{upload:async path=>{
  const bytes=await fs.readFile(path);
  if(bytes.length<=image.length||bytes.equals(image))throw Error('Unexpected encrypted file');
  uploaded=true;
  return {mediaUrl:'https://example.invalid/probe',directPath:'/test'};
 }});
 if(!uploaded||!msg.imageMessage?.mediaKey||!msg.imageMessage.fileEncSha256)throw Error('Media metadata missing');
 return {encryption:true,encoding:true,mockUpload:true,liveUpload:false};
}

import {buildCatalogCarousel} from './catalog-carousel.ts';
import {catalogButtonText} from './incoming-text.ts';
export async function probeCarousel(){
 const image=Buffer.from(MEDIA_FIXTURE,'base64'),token='a'.repeat(32);let uploads=0;
 const {content,bizNode}=await buildCatalogCarousel([1,2,3,4,5].map(number=>({
  choice:{number,productId:'test-'+number,selectionToken:token,more:number===5},
  media:{image:Buffer.from(image),jpegThumbnail:image,width:16,height:16,mimetype:'image/jpeg',caption:'Test '+number}
 })),async path=>{
  const bytes=await fs.readFile(path);if(bytes.length<=image.length||bytes.equals(image))throw Error('Encryption missing');uploads++;
  return {mediaUrl:'https://example.invalid/probe/'+uploads,directPath:'/test/'+uploads};
 });
 const decoded=proto.Message.decode(proto.Message.encode(content).finish());
 const cards=decoded.interactiveMessage?.carouselMessage?.cards??[];
 if(decoded.interactiveMessage?.body?.text!=='*KATALOG*\n\n👈 Geser untuk lihat produk.\n🖼️ Klik gambar untuk zoom.\n➡️ Ketik *LANJUT* untuk produk lainnya.\n🔎 Ketik *CARI [kata kunci]*.')throw Error('Catalog instructions mismatch');
 const id='waec:add:'+token+':2';
 const response=catalogButtonText({interactiveResponseMessage:{nativeFlowResponseMessage:{name:'quick_reply',paramsJson:JSON.stringify({id}),version:1}}});
 if(decoded.interactiveMessage?.footer?.text||cards.some(c=>c.footer?.text)||uploads!==5||cards.length!==5||cards.some(c=>!c.header?.imageMessage?.mediaKey||!c.header.imageMessage.jpegThumbnail||c.nativeFlowMessage?.buttons?.length!==2)||bizNode.tag!=='biz'||response!==id)throw Error('Carousel protocol probe failed');
 return {cards:cards.length,uploads,encoding:true,buttons:true,bizNode:true,mockUpload:true,liveUpload:false};
}

import {buildCatalogCard} from './catalog-carousel.ts';
export async function probeCard(){
 const image=Buffer.from(MEDIA_FIXTURE,'base64'),token='b'.repeat(32);let uploads=0;
 const {content,bizNode}=await buildCatalogCard({
  choice:{number:1,productId:'test-1',selectionToken:token},
  media:{image,jpegThumbnail:image,width:16,height:16,mimetype:'image/jpeg',caption:'Test product'}
 },async path=>{
  const bytes=await fs.readFile(path);if(bytes.length<=image.length||bytes.equals(image))throw Error('Encryption missing');uploads++;
  return {mediaUrl:'https://example.invalid/probe',directPath:'/test'};
 });
 const decoded=proto.Message.decode(proto.Message.encode(content).finish()).interactiveMessage;
 const buttons=decoded?.nativeFlowMessage?.buttons??[];
 const expected='waec:add:'+token+':1:2';
 const response=catalogButtonText({interactiveResponseMessage:{nativeFlowResponseMessage:{name:'quick_reply',paramsJson:JSON.stringify({id:expected}),version:1}}});
 if(decoded?.footer?.text||uploads!==1||!decoded?.header?.imageMessage?.mediaKey||!decoded.header.imageMessage.jpegThumbnail||buttons.length!==3||!buttons.some(b=>b.buttonParamsJson?.includes(expected))||bizNode.tag!=='biz'||response!==expected)throw Error('Single card probe failed');
 const digital=await buildCatalogCard({choice:{number:1,productId:'test-digital',selectionToken:token,salesCard:true,hasDemo:true},media:{image:Buffer.from(image),jpegThumbnail:image,width:16,height:16,mimetype:'image/jpeg',caption:'Digital product'}},async path=>{
  const bytes=await fs.readFile(path);if(bytes.length<=image.length||bytes.equals(image))throw Error('Encryption missing');
  return {mediaUrl:'https://example.invalid/digital',directPath:'/test-digital'};
 });
 const digitalDecoded=proto.Message.decode(proto.Message.encode(digital.content).finish()).interactiveMessage;
 const digitalButtons=digitalDecoded?.nativeFlowMessage?.buttons??[];
 if(digitalDecoded?.footer?.text||digitalButtons.length!==3||!['buy','demo','detail'].every(action=>digitalButtons.some(b=>b.buttonParamsJson?.includes('waec:'+action+':'+token+':1'))))throw Error('Digital sales card probe failed');
 return {cards:1,uploads,encoding:true,buttons:buttons.length,salesButtons:true,bizNode:true,mockUpload:true,liveUpload:false};
}
