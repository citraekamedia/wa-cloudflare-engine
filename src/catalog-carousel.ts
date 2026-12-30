import {buildInteractiveMessage,getBizNodeForMessage,prepareWAMessageMedia,type WAMessageContent,type MessageContentGenerationOptions} from '@whiskeysockets/baileys';
import type {CatalogPhoto,nextCatalogImage} from './product-media.ts';
type Photo=NonNullable<Awaited<ReturnType<typeof nextCatalogImage>>>;
export type CarouselItem={choice:CatalogPhoto;media:Photo};
function salesButtons(choice:CatalogPhoto){
 const suffix=choice.selectionToken+':'+choice.number;
 return [{type:'quick_reply' as const,id:'waec:buy:'+suffix,text:'Beli Sekarang'},...choice.hasDemo?[{type:'quick_reply' as const,id:'waec:demo:'+suffix,text:'Lihat Demo'}]:[],{type:'quick_reply' as const,id:'waec:detail:'+suffix,text:'Lihat Detail'}];
}

// Sequential encryption/upload, preserving the precomputed JPEG thumbnail and
// dimensions; the upstream interactive builder would otherwise omit them.
export async function buildCatalogCarousel(items:CarouselItem[],upload:MessageContentGenerationOptions['upload'],stillOnline=()=>true){
 if(items.length<2||items.length>3)throw Error('Carousel requires 2–3 cards');
 const prepared=new Map<unknown,WAMessageContent>();
 for(const {choice,media} of items){
  if(!choice.selectionToken||!stillOnline())throw Error('Carousel selection or connection unavailable');
  const value=await prepareWAMessageMedia({...media,caption:undefined},{upload,mediaUploadTimeoutMs:10000});
  if(!value.imageMessage?.mediaKey)throw Error('Carousel media missing');
  prepared.set(media.image,value);
 }
 const interactiveMessage=await buildInteractiveMessage({
  body:'Geser untuk melihat produk. Pilih detail atau tambahkan satu unit ke keranjang.',
  footer:'Pilihan berlaku 15 menit. Ketik KATALOG FOTO jika slider tidak tampil.',
  carousel:{cards:items.map(({choice,media})=>({
   header:{image:media.image},body:media.caption.slice(0,650),
   buttons:choice.salesCard?salesButtons(choice):[{type:'quick_reply',id:'waec:detail:'+choice.selectionToken+':'+choice.number,text:'Lihat Detail'},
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

// Native-flow card for a single item, not a one-element carousel. The body
// contains the actual price/stock from storage and the image is in the header.
export async function buildCatalogCard(item:CarouselItem,upload:MessageContentGenerationOptions['upload'],stillOnline=()=>true){
 const {choice,media}=item;
 if(!choice.selectionToken||!stillOnline())throw Error('Card selection or connection unavailable');
 const prepared=await prepareWAMessageMedia({...media,caption:undefined},{upload,mediaUploadTimeoutMs:10000});
 if(!prepared.imageMessage?.mediaKey)throw Error('Card media missing');
 if(!stillOnline())throw Error('Card connection unavailable');
 const interactiveMessage=await buildInteractiveMessage({
  header:{image:media.image},body:media.caption.slice(0,650)+(choice.salesCard?'\nPilih demo, detail, atau beli.':'\nPilih jumlah untuk keranjang.'),
  footer:'15 menit · Jika tombol tidak tampil: KATALOG FOTO',
  nativeFlow:{messageVersion:1,buttons:choice.salesCard?salesButtons(choice):[1,2,3].map(quantity=>({type:'quick_reply' as const,id:'waec:add:'+choice.selectionToken+':'+choice.number+':'+quantity,text:'Tambah '+quantity}))}
 },async()=>prepared);
 const content={interactiveMessage},bizNode=getBizNodeForMessage(content);
 if(!bizNode)throw Error('Card business node missing');
 return {content,bizNode};
}
