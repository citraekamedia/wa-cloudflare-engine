import {buildInteractiveMessage,getBizNodeForMessage,getInteractiveResponse,prepareWAMessageMedia,type WAMessageContent,type MessageContentGenerationOptions} from '@whiskeysockets/baileys';
import type {CatalogPhoto,nextCatalogImage} from './product-media.ts';
type Photo=NonNullable<Awaited<ReturnType<typeof nextCatalogImage>>>;
export type CarouselItem={choice:CatalogPhoto;media:Photo};
import {parseCatalogAction} from './catalog-action.ts';
export function catalogButtonText(content:WAMessageContent|null|undefined){
 const response=getInteractiveResponse(content);
 return response?.type==='native_flow'&&response.id&&parseCatalogAction(response.id)?response.id:undefined;
}
// Sequential encryption/upload, preserving the precomputed JPEG thumbnail and
// dimensions; the upstream interactive builder would otherwise omit them.
export async function buildCatalogCarousel(items:CarouselItem[],upload:MessageContentGenerationOptions['upload'],stillOnline=()=>true){
 if(items.length<2||items.length>3)throw Error('Carousel requires 2–3 cards');
 const prepared=new Map<unknown,WAMessageContent>();
 for(const {choice,media} of items){
  if(!choice.selectionToken||!stillOnline())throw Error('Carousel selection or connection unavailable');
  const value=await prepareWAMessageMedia(media,{upload,mediaUploadTimeoutMs:10000});
  if(!value.imageMessage?.mediaKey)throw Error('Carousel media missing');
  prepared.set(media.image,value);
 }
 const interactiveMessage=await buildInteractiveMessage({
  body:'Geser untuk melihat produk. Pilih detail atau tambahkan satu unit ke keranjang.',
  footer:'Pilihan berlaku 15 menit. Ketik KATALOG FOTO jika slider tidak tampil.',
  carousel:{cards:items.map(({choice,media})=>({
   header:{image:media.image},body:media.caption.slice(0,500),
   buttons:[{type:'quick_reply',id:'waec:detail:'+choice.selectionToken+':'+choice.number,text:'Lihat Detail'},
    {type:'quick_reply',id:'waec:add:'+choice.selectionToken+':'+choice.number,text:'+ Keranjang'}]
  })),messageVersion:1}
 },async media=>{
  const result='image' in media?prepared.get(media.image):undefined;
  if(!result)throw Error('Prepared media missing');return result;
 });
 const content={interactiveMessage},bizNode=getBizNodeForMessage(content);
 if(!bizNode)throw Error('Carousel business node missing');
 return {content,bizNode};
}
