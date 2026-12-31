import {getBusiness,correctRevision,visibleProduct,productPrice,isDirectModule,productModule} from './business-modules.ts';
import {effectivePrice} from './pricing.ts';
import {Buffer} from 'node:buffer';
import {productAvailable,key,type DB,type Product} from './commerce.ts';
export const MAX_IMAGE=512*1024,MAX_THUMB=24*1024;
export type ProductImage={bytes:Uint8Array;thumbnail:Uint8Array;width:number;height:number};
export type CatalogPhoto={moduleRevision?:number;inquiry?:boolean;productId:string;number:number;selectionToken?:string;carousel?:boolean;more?:boolean;salesCard?:boolean;hasDemo?:boolean;detailCaption?:string;detailCart?:boolean};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export function jpegDimensions(bytes:Uint8Array):{width:number;height:number}|undefined{
 if(bytes.length<12||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)return;
 for(let p=2;p+4<bytes.length;){
  if(bytes[p++]!==255)return;
  while(bytes[p]===255)p++;
  const marker=bytes[p++];if(marker===218||marker===217)return;
  if(marker===216||marker===1||(marker>=208&&marker<=215))continue;
  const len=(bytes[p]<<8)|bytes[p+1];if(len<2||p+len>bytes.length)return;
  if([192,193,194].includes(marker)&&len>=8){
   const height=(bytes[p+3]<<8)|bytes[p+4],width=(bytes[p+5]<<8)|bytes[p+6];
   return width&&height?{width,height}:undefined;
  }
  p+=len;
 }
}
function decode(value:unknown,max:number,dimension:number){
 if(typeof value!=='string'||value.length>Math.ceil(max/3)*4||value.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))return;
 const bytes=new Uint8Array(Buffer.from(value,'base64'));if(bytes.length>max)return;
 const size=jpegDimensions(bytes);
 if(!size||size.width>dimension||size.height>dimension)return;
 return {bytes,...size};
}
export function validateImage(input:unknown):ProductImage|undefined{
 if(!input||typeof input!=='object')return;
 const v=input as Record<string,unknown>,image=decode(v.image,MAX_IMAGE,1200),thumb=decode(v.thumbnail,MAX_THUMB,160);
 if(!image||!thumb)return;
 return {bytes:image.bytes,thumbnail:thumb.bytes,width:image.width,height:image.height};
}
export async function requestImage(req:Request,db:DB,id:string):Promise<Response>{
 if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id))return json({error:'Invalid product ID'},400);
 if(req.method==='GET'){
  const image=await db.get<ProductImage>(key('image',id));
  if(!image)return json({error:'Image not found'},404);
  return new Response(new Uint8Array(new URL(req.url).searchParams.get('thumbnail')==='1'?image.thumbnail:image.bytes),{headers:{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }
 if(req.method==='DELETE'){
  const found=await db.transaction(async tx=>{
   const p=await tx.get<Product>(key('product',id));if(!p)return false;
   await tx.delete(key('image',id));await tx.put(key('product',id),{...p,hasImage:false,updatedAt:Date.now()});return true;
  });return found?json({hasImage:false}):json({error:'Product not found'},404);
 }
 if(req.method!=='PUT')return json({error:'Not found'},404);
 const max=760*1024;
 if(Number(req.headers.get('Content-Length'))>max)return json({error:'Image request too large'},413);
 const reader=req.body?.getReader();if(!reader)return json({error:'Image JSON required'},400);
 let text='',total=0;const decoder=new TextDecoder();
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();return json({error:'Image request too large'},413)}text+=decoder.decode(value,{stream:true})}text+=decoder.decode()}finally{reader.releaseLock()}
 let parsed:unknown;try{parsed=JSON.parse(text)}catch{return json({error:'Invalid JSON'},400)}
 const image=validateImage(parsed);if(!image)return json({error:'JPEG required: image max 512 KiB/1200px, thumbnail max 24 KiB/160px'},400);
 const saved=await db.transaction(async tx=>{
  const p=await tx.get<Product>(key('product',id));if(!p)return false;
  await tx.put(key('image',id),image);await tx.put(key('product',id),{...p,hasImage:true,updatedAt:Date.now()});return true;
 });
 return saved?json({hasImage:true,width:image.width,height:image.height}):json({error:'Product not found'},404);
}
// Keep WhatsApp markdown balanced on each line; do not wrap a strike-through in bold.
export function catalogPriceCaption(p:Product){
 const price=productPrice(p);
 if(p.priceMode==='ask'||effectivePrice(p)>=p.price)return '*'+price+'*';
 const [amount,discount,saving,period]=price.split(' · ');
 const [oldPrice,newPrice]=amount.split(' → ');
 if(!newPrice)return price;
 return [oldPrice+'  *'+newPrice+'*',discount?'🏷️ '+discount:'',saving?'💰 '+saving:'',period?'📅 '+period:''].filter(Boolean).join('\n');
}
export async function nextCatalogImage(db:DB,choice:CatalogPhoto){
 const [p,storedImage,cfg]=await Promise.all([db.get<Product>(key('product',choice.productId)),db.get<ProductImage>(key('image',choice.productId)),getBusiness(db)]);
 if(!p||!visibleProduct(p,cfg)||!correctRevision(choice,cfg)||!productAvailable(p) )return;
 const missing=!p.hasImage||!storedImage;
 if(missing&&!choice.carousel)return;
 const image=missing?{bytes:Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDnKKKK5j5M/9k=','base64'),thumbnail:Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDnKKKK5j5M/9k=','base64'),width:16,height:16}:storedImage!;
 return {image:Buffer.from(image.bytes),jpegThumbnail:Buffer.from(image.thumbnail),width:image.width,height:image.height,mimetype:'image/jpeg',caption:choice.detailCaption??((choice.selectionToken?'*'+p.name.replace(/\*/g,'')+'*\n\n'+catalogPriceCaption(p):choice.number+'. '+p.name+'\n'+productPrice(p))+(p.category?.trim()?'\nKategori: '+p.category.trim():'')+(choice.selectionToken?'':'\nDetail: DETAIL '+choice.number+(isDirectModule(productModule(p))?' · Keranjang: BELI '+choice.number+'\nKetik TAMBAH '+choice.number+' jumlah.':' · Minat: MINAT '+choice.number+' untuk konsultasi.'))+(missing?'\n📷 Foto belum tersedia.':'')+(choice.more?'\nKetik LANJUT untuk melihat produk lainnya.':'')).slice(0,650)};
}
export const DAILY_MEDIA_LIMIT=10000;
export async function reserveMediaQuota(db:DB,units=1){
 return db.transaction(async tx=>{
  const day=new Date().toISOString().slice(0,10),k='ec:media-budget',usage=await tx.get<{day:string;count:number}>(k),count=usage?.day===day?usage.count:0;
  if(!Number.isInteger(units)||units<1||units>5||count+units>DAILY_MEDIA_LIMIT)return false;
  await tx.put(k,{day,count:count+units});return true;
 });
}
