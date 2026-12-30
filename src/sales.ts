import {MODULES,getBusiness,isDirectModule,productModule,productPrice,moduleItem,productPage,catalogKey,faqKey,memoryCustomer,correctRevision,sameBusiness,moduleDetails,type BusinessSettings,type ModuleId} from './business-modules.ts';
import {followCommand} from './followup.ts';
import {type Customer,crmNameCommand,crmWelcome,isNameCommand,isBareNameCandidate,isCrmGreeting,promoteCrm,promoteCrmInTransaction} from './crm.ts';
import {inModule,saveInquiry,canAutoRetryHandoff,requestHandoff,productAvailable,availabilityLabel,digitalDetails,cartQuote,createInvoice,latestInvoice,claimInvoice,orderStatusLabel,customerIdOf,defaultBot,key,type Bot,type Handoff,type Cart,type DB,type FAQ,type Incoming,type OrderLine,type Order,type Product,type Quote,type PaymentSettings} from './commerce.ts';
import {converse,reserveAI,aiCooldown,isSafeAiText,chooseCatalogMissStyle,type MissStyle,type GeminiConfig,type ProductField,type ProductProfile} from './gemini.ts';
import {readMemory,rememberTurn,enableMemory,forgetMemory} from './assistant-memory.ts';
import {parseCatalogAction} from './catalog-action.ts';
import type {CatalogPhoto} from './product-media.ts';
const money=(n:number)=>'Rp'+n.toLocaleString('id-ID');
const norm=(s:string)=>s.toLocaleLowerCase('id-ID').normalize('NFKC').trim();
// WhatsApp copy/paste may preserve bold markers and invisible directional marks.
const paymentInput=(s:string)=>norm(s).replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g,'').replace(/\*/g,'').trim();
// Payment/status inquiries remain available while a human is handling the chat.
export function allowedDuringTakeover(text:string){
 const input=norm(text);
 return !!followCommand(text)||/^(?:sudah\s+bayar|konfirmasi\s+pembayaran)\b/.test(paymentInput(text))||/^(?:invoice|tagihan|status pesanan|status order|bot|lupa chat)$/.test(input);
}

const tokenize=(s:string)=>norm(s).split(/[^\p{L}\p{N}]+/u).filter(t=>t.length>=2&&!['apa','yang','dan','ada','saya','untuk','berapa','kak','dong','mau','ingin','tolong','bisa','kah','produk','harga','cari','jual','punya'].includes(t));
type CatalogPage={query:string;category?:string;forcePhotos:boolean;forceText:boolean;cursor?:string};
type Selection={moduleRevision?:number;ids:string[];expiresAt:number;token?:string;page?:CatalogPage;nextCursor?:string};
const SELECTION_TTL=24*60*60_000;
const PRODUCT_FOCUS_TTL=30*60_000;
type ProductFocus={moduleRevision?:number;productId:string;expiresAt:number};
// Resolve simple factual questions locally and keep replies grounded in saved facts.
function questionField(input:string):ProductField|undefined{
 if(/\b(?:fitur(?:nya)?|manfaat(?:nya)?|kegunaan(?:nya)?|kelebihan(?:nya)?|fungsi(?:nya)?|deskripsi|keunggulan(?:nya)?)\b/.test(input))return 'description';
 if(/\b(?:harga(?:nya)?|biaya(?:nya)?)\b/.test(input))return 'price';
 if(/\b(?:lisensi(?:nya)?|lifetime|langganan|subscription)\b/.test(input))return 'license';
 if(/\b(?:platform(?:nya)?|kompatibel|windows|android|ios|macos)\b/.test(input))return 'platform';
 if(/\b(?:akses(?:nya)?|aktivasi(?:nya)?|instalasi|pengiriman)\b/.test(input))return 'delivery';
 if(/\b(?:stok(?:nya)?|kuota(?:nya)?)\b/.test(input))return 'availability';
 if(/\b(?:kategori(?:nya)?|jenis(?:nya)?)\b/.test(input))return 'category';
 if(/\b(?:lokasi(?:nya)?|luas(?:nya)?|sertifikat(?:nya)?|transmisi(?:nya)?|tahun(?:nya)?|kilometer(?:nya)?|tenor(?:nya)?|syarat(?:nya)?|durasi(?:nya)?|spesifikasi(?:nya)?|merek(?:nya)?|varian(?:nya)?|ukuran(?:nya)?)\b/.test(input))return 'details';
}
const referringWords=new Set('apa apakah berapa yang itu ini tersebut tadi produk kak ya dong saja sih kok untuk nya kalau bagaimana gimana seperti bisa dijelaskan jelaskan sebutkan fitur fiturnya manfaat manfaatnya kegunaan kegunaannya fungsi fungsinya kelebihan kelebihannya keunggulan keunggulannya deskripsi harga harganya biaya biayanya lisensi lisensinya lifetime langganan subscription platform platformnya kompatibel windows android ios macos akses aksesnya aktivasi aktivasinya instalasi pengiriman stok stoknya kuota kuotanya kategori kategorinya jenis jenisnya lokasi lokasinya luas luasnya sertifikat sertifikatnya transmisi transmisinya tahun tahunnya kilometer kilometernya tenor tenornya syarat syaratnya durasi durasinya spesifikasi spesifikasinya merek mereknya varian variannya ukuran ukurannya'.split(' '));
function onlyRefersToProduct(input:string){return input.split(/[^\p{L}\p{N}]+/u).filter(Boolean).every(w=>referringWords.has(w))}
function namedProducts(products:Product[],input:string){
 const terms=new Set(input.split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>=2&&!referringWords.has(w)&&!['ai','wa','pro','digital','software','web'].includes(w)));
 const direct=products.filter(p=>norm(p.name).length>=3&&(' '+input.replace(/[^\p{L}\p{N}]+/gu,' ')+' ').includes(' '+norm(p.name).replace(/[^\p{L}\p{N}]+/gu,' ')+' '));
 if(direct.length)return direct;
 return terms.size?products.filter(p=>[...terms].every(w=>norm(p.name).split(/[^\p{L}\p{N}]+/u).includes(w))):[];
}
function productAnswer(p:Product,field:ProductField,bot:Bot,excerpt?:string){
 const intro=bot.aiTone==='professional'?'Berikut informasi ':'Baik, Kak. ';
 const missing='Informasi ini belum tercantum di katalog. Kakak bisa bertanya kepada admin.';
 switch(field){
 case 'description':return p.description.trim()?intro+p.name+':\n'+(excerpt&&p.description.split(/(?<=[.!?])\s+|\n+/u).some(line=>line.trim()===excerpt)?excerpt:p.description.trim()):intro+p.name+'. '+missing;
 case 'price':return p.priceMode==='ask'||p.priceMode==='from'||productModule(p)==='finance'?intro+p.name+' — '+productPrice(p)+'.':intro+'Harga '+p.name+' adalah '+money(p.price)+'.';
 case 'details':return intro+p.name+':\n'+(digitalDetails(p)||missing);
 case 'license':return p.license?.trim()?intro+'Lisensi '+p.name+': '+p.license.trim()+'.':intro+p.name+'. '+missing;
 case 'platform':return p.platform?.trim()?intro+'Platform '+p.name+': '+p.platform.trim()+'.':intro+p.name+'. '+missing;
 case 'delivery':return p.delivery?.trim()?intro+'Akses '+p.name+': '+p.delivery.trim()+'.':intro+p.name+'. '+missing;
 case 'availability':return intro+p.name+' — '+availabilityLabel(p)+'.';
 case 'category':return intro+p.name+' termasuk kategori '+productCategory(p)+'.';
 }
}
function productProfile(p:Product):ProductProfile{
 return {name:p.name,description:p.description,price:p.priceMode==='ask'?undefined:p.price,priceLabel:productPrice(p),details:moduleDetails(p),category:p.category,digitalType:p.digitalType,license:p.license,platform:p.platform,delivery:p.delivery,availability:availabilityLabel(p)};
}

const productCategory=(p:Product)=>p.category?.trim()||"Lainnya";
export const SALES_HELP='Perintah: KATALOG, KATEGORI, LANJUT, CARI nama produk, FOTO nomor, DETAIL nomor, DEMO nomor, TAMBAH nomor jumlah, KERANJANG, UBAH nomor jumlah, HAPUS KERANJANG nomor, BELANJA LAGI, CHECKOUT, KONFIRMASI PESANAN, BATAL CHECKOUT.';
const renderLines=(lines:OrderLine[])=>lines.map((p,i)=>(i+1)+'. '+p.name+' × '+p.quantity+' — '+money(p.subtotal)).join('\n');
function matchingProducts(products:Product[],query:string){
 const terms=tokenize(query);
 return products.filter(p=>productAvailable(p)&&(!terms.length||terms.every(t=>norm(p.name+' '+(p.category??'')+' '+p.description+' '+(p.digitalType??'')+' '+(p.platform??'')+' '+(p.license??'')+' '+moduleDetails(p)).includes(t))));
}
export function searchProducts(products:Product[],query:string){
 return matchingProducts(products,query).slice(0,8);
}
// Recover common shopping questions without inventing product facts.
export function localShoppingQuery(products:Product[],text:string):string|undefined{
 const input=norm(text),words=new Set(tokenize(input));
 if(/\b(?:bayar|pembayaran|transfer|checkout|konfirmasi|batalkan|hapus|tambah|pesan|order|ongkir|pengiriman|lokasi|alamat|jam buka)\b/.test(input))return;
 const broad=/\b(?:rekomendasi|saran|pilihan|alternatif|menu lain(?:nya)?|produk lain(?:nya)?|makanan lain(?:nya)?)\b/.test(input);
 const shopping=broad||/\b(?:ada|harga|berapa|jual|punya|stok|detail|foto|lihat)\b/.test(input);
 if(!shopping)return;
 const active=products.filter(p=>productAvailable(p));
 const matches=(label:string)=>{const terms=tokenize(label);return terms.length>0&&terms.every(t=>words.has(t))};
 const labels=active.flatMap(p=>[p.name,p.category??'',p.digitalType??'']).filter(matches).sort((a,b)=>b.length-a.length);
 if(labels.length)return labels[0];
 if(broad)return ''; // broad request, show actual available products, not a fictitious category
}
export function findFaq(faqs:FAQ[],query:string):FAQ|undefined{
 const q=norm(query),words=tokenize(q);if(!words.length)return;
 return faqs.find(f=>norm(f.question)===q)||faqs.map(f=>({f,score:tokenize(f.question).filter(t=>words.includes(t)).length,terms:tokenize(f.question).length})).filter(f=>f.score>0&&(f.score>=2||f.terms===1)).sort((a,b)=>b.score-a.score)[0]?.f;
}
// Keep business facts and next steps renderable without any provider. Gemini
// only selects the phrasing style; it never asserts that an item is available.
function configuredCatalogMiss(bot:Bot,hasAlternatives:boolean){return (hasAlternatives?bot.catalogMissReply:bot.catalogEmptyReply)?.trim()||undefined}
function catalogMiss(hasAlternatives:boolean,style:MissStyle,bot:Bot){
 const custom=configuredCatalogMiss(bot,hasAlternatives);if(custom)return custom;
 const finding=hasAlternatives?'saya belum menemukan produk yang sesuai di katalog saat ini':'saya belum menemukan produk yang bisa ditawarkan di katalog saat ini';
 const reply=style==='professional'
  ?'Mohon maaf, '+finding+'. '+(hasAlternatives?'Silakan ketik KATALOG untuk melihat pilihan lainnya.':'Silakan ketik ADMIN jika Anda memerlukan bantuan.')
  :style==='concise'
  ?'Maaf ya, Kak, '+finding+'. '+(hasAlternatives?'Mau lihat pilihan lain? Ketik KATALOG, ya.':'Ketik ADMIN kalau Kakak ingin bertanya langsung.')
  :'Maaf ya, Kak, '+finding+'. '+(hasAlternatives?'Boleh saya bantu carikan pilihan lainnya? Kakak bisa ketik KATALOG.':'Kalau Kakak berkenan, ketik ADMIN supaya bisa bertanya langsung.');
 return reply+(bot.catalogUrl?'\nKatalog lengkap: '+bot.catalogUrl:'');
}
async function catalog(db:DB,id:string,bot:Bot,cfg:BusinessSettings,page:CatalogPage,photos:CatalogPhoto[]=[],onMiss?:(hasAlternatives:boolean)=>Promise<string>){
 const {query,category,forcePhotos,forceText,cursor}=page;
 // Cursor traversal has no fixed total product count. Each request scans at
 // most 101 records and plans up to three images, never an unlimited upload.
 const rows=await productPage(db,cfg.activeModule,101,cursor);
 const pairs=[...rows],batch=pairs.slice(0,100),products=batch.map(([,p])=>p).filter(p=>inModule(p,cfg.activeModule));
 const matches=matchingProducts(products,query).filter(p=>category===undefined||norm(productCategory(p))===norm(category));
 const carousel=!!bot.catalogCarousel&&!forcePhotos;
 const images=!!bot.catalogImages&&!forceText,limit=images?(carousel?3:2):8;
 const shown=matches.slice(0,limit),last=shown.at(-1);
 const nextCursor=matches.length>limit&&last?batch.find(([,p])=>p.id===last.id)?.[0]:pairs.length>100?batch.at(-1)?.[0]:undefined;
 const token=crypto.randomUUID().replaceAll('-','');
 await db.delete(key('product-focus',id));
 await db.put(key('selection',id),{moduleRevision:cfg.revision,ids:shown.map(p=>p.id),expiresAt:Date.now()+SELECTION_TTL,token,page,nextCursor} satisfies Selection);
 // A mixed page falls back to text rather than hiding products without images.
 if(images&&shown.length&&shown.every(p=>p.hasImage))photos.push(...shown.map((p,i)=>({productId:p.id,number:i+1,moduleRevision:cfg.revision,inquiry:!isDirectModule(cfg.activeModule),...(!forcePhotos?{selectionToken:token,carousel,salesCard:true,hasDemo:!!p.demoUrl}:{}),more:!!nextCursor&&i===shown.length-1})));
 if(!shown.length){
  if(nextCursor)return 'Belum menemukan pilihan di bagian ini, Kak. Ketik LANJUT untuk melihat produk lainnya.';
  if(cursor)return 'Itu semua pilihan yang tersedia, Kak. Ketik KATEGORI atau KATALOG untuk melihat pilihan lain.';
  const available=products.some(p=>productAvailable(p));return onMiss?onMiss(available):catalogMiss(available,'warm',bot);
 }
 return ('Katalog '+moduleItem(cfg.activeModule)+(category?' — '+category:query?' — '+query.slice(0,80):'')+':\n'+shown.map((p,i)=>(i+1)+'. '+p.name+' — '+productPrice(p)+(p.category?.trim()?' · '+p.category.trim():'')).join('\n')+(isDirectModule(cfg.activeModule)?'\n\nDetail: ketik DETAIL nomor. Beli: BELI nomor, atau TAMBAH nomor jumlah.':'\n\nDetail: ketik DETAIL nomor. Minat: MINAT nomor untuk konsultasi admin.')+(nextCursor?'\nKetik LANJUT untuk melihat produk lainnya.':'')+(bot.catalogUrl?'\nKatalog lengkap: '+bot.catalogUrl:'')).slice(0,2000);
}
async function listCategories(db:DB,cfg:BusinessSettings){
 const rows=await productPage(db,cfg.activeModule,101),products=[...rows.values()].slice(0,100).filter(p=>inModule(p,cfg.activeModule)&&productAvailable(p));
 const categories=new Map<string,string>();
 for(const p of products){const label=productCategory(p);categories.set(norm(label),label)}
 const labels=[...categories.values()].sort((a,b)=>a.localeCompare(b,'id'));
 if(!labels.length)return 'Belum ada kategori produk yang tersedia, Kak. Ketik KATALOG atau ADMIN.';
 const listed=labels.slice(0,15);
 return 'Kategori produk:\n'+listed.map(label=>'• '+label).join('\n')+'\n\nKetik KATEGORI diikuti nama kategori, misalnya KATEGORI '+listed[0]+'.'+(labels.length>15||rows.size>100?'\nKategori lainnya bisa dicari langsung dengan nama kategori.':'');
}
function invoiceText(order:Order){
 const i=order.invoice!;
 const payment=order.total===0?'Tidak ada biaya yang harus ditransfer.':i.payment.methods.map(m=>m.provider+' ('+(m.kind==='bank'?'Transfer bank':'E-wallet')+')\n'+m.number+' — a.n. '+m.holder).join('\n\n');
 return '*INVOICE '+i.code+'*'+(i.storeName?'\n'+i.storeName:'')+'\nTanggal: '+new Date(order.createdAt+7*60*60_000).toISOString().slice(0,10)+' (WIB)\n\n'+renderLines(order.items)+'\n\n*Total: '+money(order.total)+'*\nStatus: '+(i.claimedAt?'Menunggu verifikasi admin':'Belum diverifikasi')+'\n\n'+(order.total===0?payment:'*Metode pembayaran*\n'+payment)+'\n\n'+(i.payment.instructions?i.payment.instructions+'\n':'')+'Setelah '+(order.total===0?'siap melanjutkan':'transfer')+', ketik *SUDAH BAYAR '+i.code+'*'+(order.total===0?'':'. Kirim bukti transfer ke chat ini untuk diperiksa admin')+'. Admin akan memeriksa secara manual. Jangan transfer ulang jika sudah membayar.';
}
// Buying adds to cart; invoice requires explicit checkout confirmation.
async function prepareBuy(db:DB,id:string,expected:BusinessSettings,index?:number,token?:string){
 try{return await db.transaction(async tx=>{
  const cfg=await getBusiness(tx);if(!sameBusiness(cfg,expected))return 'Katalog berubah. Ketik KATALOG kembali.';if(!isDirectModule(cfg.activeModule))return 'Modul ini menggunakan konsultasi. Ketik KATALOG lalu MINAT nomor.';
  const pending=await latestInvoice(tx,id);
  if(pending?.status==='pending')return 'Kak, masih ada invoice yang belum selesai. Berikut invoice sebelumnya:\n\n'+invoiceText(pending);
  const chosen=await tx.get<Selection>(key('selection',id)),valid=chosen&&correctRevision(chosen,cfg)&&chosen.expiresAt>=Date.now();
  let productId:string|undefined;
  if(index!==undefined){
   if(!valid||(token!==undefined&&chosen.token!==token))return 'Pilih produk terlebih dahulu, Kak. Ketik KATALOG.';
   productId=chosen.ids[index-1];
  }else{
   const focus=await tx.get<ProductFocus>(key('product-focus',id));
   if(focus&&correctRevision(focus,cfg)&&focus.expiresAt>Date.now())productId=focus.productId;
   if(!productId&&valid&&chosen.ids.length===1)productId=chosen.ids[0];
   if(!productId&&(!valid||!chosen.ids.length)){
    const rows=await productPage(tx,cfg.activeModule,101);
    const available=[...rows.values()].filter(p=>inModule(p,cfg.activeModule)&&productAvailable(p));
    if(rows.size<=100&&available.length===1)productId=available[0].id;
   }
  }
  if(!productId)return 'Produk mana yang ingin Kakak beli? Pilih + Keranjang pada kartu produk atau ketik BELI diikuti nomor produk.';
  const p=await tx.get<Product>(key('product',productId));if(!p||!inModule(p,cfg.activeModule)||!productAvailable(p))return 'Produk tidak tersedia. Ketik KATALOG lagi.';
  const cart=await tx.get<Cart>(catalogKey('cart',id,cfg.activeModule))??{customerId:id,items:[],updatedAt:0};
  if(cart.items.some(line=>line.productId===productId))return 'Produk sudah ada di keranjang. Ketik KERANJANG, BELANJA LAGI atau CHECKOUT.';
  if(cart.items.length>=20)return 'Keranjang maksimal 20 produk berbeda.';
  cart.items.push({productId,quantity:1});cart.updatedAt=Date.now();
  await tx.put(catalogKey('cart',id,cfg.activeModule),cart);await tx.delete(catalogKey('quote',id,cfg.activeModule));
  await promoteCrmInTransaction(tx,id,'negotiation');
  return '✅ '+p.name+' masuk keranjang.\n\nBELANJA LAGI — lihat katalog\nKERANJANG — periksa belanjaan\nCHECKOUT — lanjut pemesanan.';
 })}catch{return 'Pesanan belum dapat disiapkan. Periksa KERANJANG atau hubungi ADMIN.'}
}
function productDetails(p:Product,number:number){
 const cta='\n'+(p.demoUrl?'Ketik DEMO '+number+' untuk melihat demo. ':'')+(isDirectModule(productModule(p))?'Ketik BELI '+number+' untuk memasukkan ke keranjang.':'Ketik MINAT '+number+' untuk konsultasi dengan admin.');return ('Detail produk: '+p.name+' — '+productPrice(p)+'\n'+availabilityLabel(p)+(digitalDetails(p)?'\n'+digitalDetails(p):'')+(p.description?'\n'+p.description:'')).slice(0,1800-cta.length)+cta;
}
async function editCart(db:DB,id:string,index:number,qty:number,token?:string){
 return db.transaction(async tx=>{
  const cfg=await getBusiness(tx);if(!isDirectModule(cfg.activeModule))return 'Modul ini menggunakan konsultasi. Ketik MINAT nomor.';
  const chosen=await tx.get<Selection>(key('selection',id));
  if(!chosen||!correctRevision(chosen,cfg)||chosen.expiresAt<Date.now()||(token!==undefined&&chosen.token!==token)||!chosen.ids[index-1])return 'Pilihan tidak tersedia. Ketik KATALOG lagi.';
  const productId=chosen.ids[index-1],cart=await tx.get<Cart>(catalogKey('cart',id,cfg.activeModule))??{customerId:id,items:[],updatedAt:0};
  const p=await tx.get<Product>(key('product',productId));
  if(!p||!inModule(p,cfg.activeModule))return 'Produk tidak tersedia.';
  const previous=cart.items.find(line=>line.productId===productId);
  if(qty===0){cart.items=cart.items.filter(line=>line.productId!==productId)}
  else{
   const total=(previous?.quantity??0)+qty;
   if(!productAvailable(p,total)||total>100)return 'Jumlah melebihi stok tersedia atau batas 100 unit.';
   if(!previous&&cart.items.length>=20)return 'Keranjang maksimal 20 produk berbeda.';
   if(previous)previous.quantity=total;
   else cart.items.push({productId,quantity:total});
  }
  cart.updatedAt=Date.now();await tx.put(catalogKey('cart',id,cfg.activeModule),cart);await tx.delete(catalogKey('quote',id,cfg.activeModule));
  if(qty>0)await promoteCrmInTransaction(tx,id,'negotiation');
  return qty===0?'Produk dihapus dari keranjang.':'Ditambahkan: '+p.name+' × '+qty+'. Ketik BELANJA LAGI, KERANJANG atau CHECKOUT.';
 });
}
async function prepareInquiry(db:DB,id:string,expected:BusinessSettings,index?:number,token?:string){
 try{return await db.transaction(async tx=>{
  const cfg=await getBusiness(tx);
  if(!sameBusiness(cfg,expected)||isDirectModule(cfg.activeModule))return 'Katalog berubah. Ketik KATALOG kembali.';
  const chosen=await tx.get<Selection>(key('selection',id));
  const valid=chosen&&correctRevision(chosen,cfg)&&chosen.expiresAt>=Date.now();
  if(index!==undefined&&(!valid||(token!==undefined&&chosen.token!==token)))return 'Pilihan tidak berlaku. Ketik KATALOG kembali.';
  const focus=await tx.get<ProductFocus>(key('product-focus',id));
  const productId=index!==undefined?chosen?.ids[index-1]:focus&&correctRevision(focus,cfg)&&focus.expiresAt>Date.now()?focus.productId:valid&&chosen.ids.length===1?chosen.ids[0]:undefined;
  if(!productId)return 'Pilih penawaran terlebih dahulu. Ketik KATALOG, lalu MINAT nomor atau ADMIN untuk konsultasi.';
  const p=await tx.get<Product>(key('product',productId));
  if(!p||!inModule(p,cfg.activeModule)||!productAvailable(p))return 'Penawaran tidak tersedia. Ketik KATALOG kembali.';
  await saveInquiry(tx,id,p,cfg);
  return 'Minat pada '+p.name+' tercatat. Admin dapat membantu konsultasi'+(cfg.activeModule==='property'?' atau survei':cfg.activeModule==='dealer'?' atau test drive':'')+'. Belum ada pesanan atau invoice. '+(cfg.activeModule==='finance'?'Jangan kirim dokumen identitas atau data rekening di chat. ':'')+'Chatbot dijeda sementara. Ketik BOT untuk kembali.';
 })}catch{return 'Permintaan belum tersimpan. Ketik ADMIN untuk bantuan.'}
}
export async function salesReply(db:DB,item:Incoming,config:GeminiConfig={},photos:CatalogPhoto[]=[],diagnostic?:(event:string,code?:number)=>Promise<void>,request=fetch,onHandoff?:()=>void,onShoppingButtons?:(buttons:{id:string;text:string}[])=>void):Promise<string|undefined>{
 const [rawBot,cfg]=await Promise.all([db.get<Bot>('ec:bot'),getBusiness(db)]);const original=rawBot??defaultBot;if(!original.enabled)return;
 const direct=isDirectModule(cfg.activeModule),bot=cfg.activeModule==='finance'?{...original,aiEnabled:false,aiMemory:false}:original;
 const assistantName=bot.assistantName?.trim()||(/\b(?:perkenalkan\s+)?saya\s+([\p{L}\p{N}][\p{L}\p{N} -]{0,30}?)\s+(?:assistant|asisten)(?:\s+AI)?\b/iu.exec(bot.welcome)?.[1]??'');
 const id=customerIdOf(item),memoryId=memoryCustomer(id,cfg.activeModule),input=norm(item.text),faq=()=>db.get<FAQ[]>(faqKey(cfg.activeModule)).then(rows=>rows??[]);
 const help=direct?SALES_HELP:'Perintah: KATALOG, KATEGORI, LANJUT, CARI nama, FOTO nomor, DETAIL nomor, MINAT nomor, ADMIN.';
 let aiAttempted=false,missStyle:MissStyle|undefined;
 const renderCatalog=async(query='',forcePhotos=false,forceText=false,category?:string,cursor?:string)=>{await promoteCrm(db,id,'interested');return catalog(db,id,bot,cfg,{query,forcePhotos,forceText,category,cursor},photos,async available=>{
  const custom=configuredCatalogMiss(bot,available);if(custom){await diagnostic?.('catalog_reply_custom');return custom}
  let style=missStyle;
  // Natural-language classification already carries a choice. Do not spend
  // another request or retry after failure. Direct commands may use one
  // synthetic, bounded style-selection request only when no item matches.
  if(bot.aiEnabled&&!aiAttempted&&config.GEMINI_API_KEY?.trim()&&await reserveAI(db)){
   const result=await chooseCatalogMissStyle(config,bot.aiTone,available,request);
   if(result.ok)style=result.style;else{await aiCooldown(db,result.code);await diagnostic?.('ai_catalog_polish_'+result.reason,result.code)}
  }
  if(bot.aiEnabled)await diagnostic?.(style?'ai_catalog_polished':'catalog_polish_local');
  return catalogMiss(available,style??(bot.aiTone==='professional'?'professional':bot.aiTone==='casual'?'concise':'warm'),bot);
 });};
 const hk=key('handoff',id);
 const escalate=async(fallback:string)=>{
  const h=await requestHandoff(db,id,'fallback');
  if(!h)return fallback||undefined;
  onHandoff?.();await diagnostic?.('handoff_fallback');
  return (fallback||bot.handoffReply?.trim()||'Maaf, Kak. Admin kami akan membantu.')+'\nChatbot dijeda sementara. Ketik BOT untuk kembali.';
 };
 // Explicit payment reports are recorded even during handoff, never sent to AI.
 const paid=/^(?:sudah\s+bayar|konfirmasi\s+pembayaran)(?:\s+(inv-(?:[0-9]{8}|[a-f0-9]{16})))?[.!]?$/.exec(paymentInput(item.text));
 if(paid){
  const order=await claimInvoice(db,id,paid[1]);
  if(!order?.invoice)return 'Invoice tidak ditemukan untuk chat ini, Kak. Silakan hubungi ADMIN.';
  if(order.status==='cancelled')return 'Invoice sudah dibatalkan. Jangan transfer; hubungi admin jika sudah membayar.';
  if(order.status==='confirmed'||order.status==='processing'||order.status==='fulfilled')return 'Invoice '+order.invoice.code+' sudah diverifikasi admin. Status: '+orderStatusLabel(order.status)+'.';
  onHandoff?.();
  const name=(await db.get<Customer>(key('customer',id)))?.name?.trim();
  await diagnostic?.('payment_confirmation_received');
  return 'Terima kasih, Kak'+(name?' '+name:'')+'! 😊\n\nKonfirmasi pembayaran untuk invoice *'+order.invoice.code+'* akan saya teruskan ke Admin untuk segera memeriksa pembayaran Kakak. Mohon ditunggu ya.';
 }
}
function productProfile(p:Product):ProductProfile{
 return {name:p.name,description:p.description,price:p.priceMode==='ask'?undefined:p.price,priceLabel:productPrice(p),details:moduleDetails(p),category:p.category,digitalType:p.digitalType,license:p.license,platform:p.platform,delivery:p.delivery,availability:availabilityLabel(p)};
}

const productCategory=(p:Product)=>p.category?.trim()||"Lainnya";
export const SALES_HELP='Perintah: KATALOG, KATEGORI, LANJUT, CARI nama produk, FOTO nomor, DETAIL nomor, DEMO nomor, TAMBAH nomor jumlah, HAPUS nomor, KERANJANG, CHECKOUT, KONFIRMASI kode.';
const renderLines=(lines:OrderLine[])=>lines.map((p,i)=>(i+1)+'. '+p.name+' × '+p.quantity+' — '+money(p.subtotal)).join('\n');
function matchingProducts(products:Product[],query:string){
 const terms=tokenize(query);
 return products.filter(p=>productAvailable(p)&&(!terms.length||terms.every(t=>norm(p.name+' '+(p.category??'')+' '+p.description+' '+(p.digitalType??'')+' '+(p.platform??'')+' '+(p.license??'')+' '+moduleDetails(p)).includes(t))));
}
export function searchProducts(products:Product[],query:string){
 return matchingProducts(products,query).slice(0,8);
}
// Recover common shopping questions without inventing product facts.
export function localShoppingQuery(products:Product[],text:string):string|undefined{
 const input=norm(text),words=new Set(tokenize(input));
 if(/\b(?:bayar|pembayaran|transfer|checkout|konfirmasi|batalkan|hapus|tambah|pesan|order|ongkir|pengiriman|lokasi|alamat|jam buka)\b/.test(input))return;
 const broad=/\b(?:rekomendasi|saran|pilihan|alternatif|menu lain(?:nya)?|produk lain(?:nya)?|makanan lain(?:nya)?)\b/.test(input);
 const shopping=broad||/\b(?:ada|harga|berapa|jual|punya|stok|detail|foto|lihat)\b/.test(input);
 if(!shopping)return;
 const active=products.filter(p=>productAvailable(p));
 const matches=(label:string)=>{const terms=tokenize(label);return terms.length>0&&terms.every(t=>words.has(t))};
 const labels=active.flatMap(p=>[p.name,p.category??'',p.digitalType??'']).filter(matches).sort((a,b)=>b.length-a.length);
 if(labels.length)return labels[0];
 if(broad)return ''; // broad request, show actual available products, not a fictitious category
}
export function findFaq(faqs:FAQ[],query:string):FAQ|undefined{
 const q=norm(query),words=tokenize(q);if(!words.length)return;
 return faqs.find(f=>norm(f.question)===q)||faqs.map(f=>({f,score:tokenize(f.question).filter(t=>words.includes(t)).length,terms:tokenize(f.question).length})).filter(f=>f.score>0&&(f.score>=2||f.terms===1)).sort((a,b)=>b.score-a.score)[0]?.f;
}
// Keep business facts and next steps renderable without any provider. Gemini
// only selects the phrasing style; it never asserts that an item is available.
function configuredCatalogMiss(bot:Bot,hasAlternatives:boolean){return (hasAlternatives?bot.catalogMissReply:bot.catalogEmptyReply)?.trim()||undefined}
function catalogMiss(hasAlternatives:boolean,style:MissStyle,bot:Bot){
 const custom=configuredCatalogMiss(bot,hasAlternatives);if(custom)return custom;
 const finding=hasAlternatives?'saya belum menemukan produk yang sesuai di katalog saat ini':'saya belum menemukan produk yang bisa ditawarkan di katalog saat ini';
 const reply=style==='professional'
  ?'Mohon maaf, '+finding+'. '+(hasAlternatives?'Silakan ketik KATALOG untuk melihat pilihan lainnya.':'Silakan ketik ADMIN jika Anda memerlukan bantuan.')
  :style==='concise'
  ?'Maaf ya, Kak, '+finding+'. '+(hasAlternatives?'Mau lihat pilihan lain? Ketik KATALOG, ya.':'Ketik ADMIN kalau Kakak ingin bertanya langsung.')
  :'Maaf ya, Kak, '+finding+'. '+(hasAlternatives?'Boleh saya bantu carikan pilihan lainnya? Kakak bisa ketik KATALOG.':'Kalau Kakak berkenan, ketik ADMIN supaya bisa bertanya langsung.');
 return reply+(bot.catalogUrl?'\nKatalog lengkap: '+bot.catalogUrl:'');
}
async function catalog(db:DB,id:string,bot:Bot,cfg:BusinessSettings,page:CatalogPage,photos:CatalogPhoto[]=[],onMiss?:(hasAlternatives:boolean)=>Promise<string>){
 const {query,category,forcePhotos,forceText,cursor}=page;
 // Cursor traversal has no fixed total product count. Each request scans at
 // most 101 records and plans up to three images, never an unlimited upload.
 const rows=await productPage(db,cfg.activeModule,101,cursor);
 const pairs=[...rows],batch=pairs.slice(0,100),products=batch.map(([,p])=>p).filter(p=>inModule(p,cfg.activeModule));
 const matches=matchingProducts(products,query).filter(p=>category===undefined||norm(productCategory(p))===norm(category));
 const carousel=!!bot.catalogCarousel&&!forcePhotos;
 const images=!!bot.catalogImages&&!forceText,limit=images?(carousel?3:2):8;
 const shown=matches.slice(0,limit),last=shown.at(-1);
 const nextCursor=matches.length>limit&&last?batch.find(([,p])=>p.id===last.id)?.[0]:pairs.length>100?batch.at(-1)?.[0]:undefined;
 const token=crypto.randomUUID().replaceAll('-','');
 await db.delete(key('product-focus',id));
 await db.put(key('selection',id),{moduleRevision:cfg.revision,ids:shown.map(p=>p.id),expiresAt:Date.now()+SELECTION_TTL,token,page,nextCursor} satisfies Selection);
 // A mixed page falls back to text rather than hiding products without images.
 if(images&&shown.length&&shown.every(p=>p.hasImage))photos.push(...shown.map((p,i)=>({productId:p.id,number:i+1,moduleRevision:cfg.revision,inquiry:!isDirectModule(cfg.activeModule),...(!forcePhotos?{selectionToken:token,carousel,salesCard:true,hasDemo:!!p.demoUrl}:{}),more:!!nextCursor&&i===shown.length-1})));
 if(!shown.length){
  if(nextCursor)return 'Belum menemukan pilihan di bagian ini, Kak. Ketik LANJUT untuk melihat produk lainnya.';
  if(cursor)return 'Itu semua pilihan yang tersedia, Kak. Ketik KATEGORI atau KATALOG untuk melihat pilihan lain.';
  const available=products.some(p=>productAvailable(p));return onMiss?onMiss(available):catalogMiss(available,'warm',bot);
 }
 return ('Katalog '+moduleItem(cfg.activeModule)+(category?' — '+category:query?' — '+query.slice(0,80):'')+':\n'+shown.map((p,i)=>(i+1)+'. '+p.name+' — '+productPrice(p)+(p.category?.trim()?' · '+p.category.trim():'')).join('\n')+(isDirectModule(cfg.activeModule)?'\n\nDetail: ketik DETAIL nomor. Beli: BELI nomor, atau TAMBAH nomor jumlah.':'\n\nDetail: ketik DETAIL nomor. Minat: MINAT nomor untuk konsultasi admin.')+(nextCursor?'\nKetik LANJUT untuk melihat produk lainnya.':'')+(bot.catalogUrl?'\nKatalog lengkap: '+bot.catalogUrl:'')).slice(0,2000);
}
async function listCategories(db:DB,cfg:BusinessSettings){
 const rows=await productPage(db,cfg.activeModule,101),products=[...rows.values()].slice(0,100).filter(p=>inModule(p,cfg.activeModule)&&productAvailable(p));
 const categories=new Map<string,string>();
 for(const p of products){const label=productCategory(p);categories.set(norm(label),label)}
 const labels=[...categories.values()].sort((a,b)=>a.localeCompare(b,'id'));
 if(!labels.length)return 'Belum ada kategori produk yang tersedia, Kak. Ketik KATALOG atau ADMIN.';
 const listed=labels.slice(0,15);
 return 'Kategori produk:\n'+listed.map(label=>'• '+label).join('\n')+'\n\nKetik KATEGORI diikuti nama kategori, misalnya KATEGORI '+listed[0]+'.'+(labels.length>15||rows.size>100?'\nKategori lainnya bisa dicari langsung dengan nama kategori.':'');
}
function invoiceText(order:Order){
 const i=order.invoice!;
 const payment=order.total===0?'Tidak ada biaya yang harus ditransfer.':i.payment.methods.map(m=>m.provider+' ('+(m.kind==='bank'?'Transfer bank':'E-wallet')+')\n'+m.number+' — a.n. '+m.holder).join('\n\n');
 return '*INVOICE '+i.code+'*'+(i.storeName?'\n'+i.storeName:'')+'\nTanggal: '+new Date(order.createdAt+7*60*60_000).toISOString().slice(0,10)+' (WIB)\n\n'+renderLines(order.items)+'\n\n*Total: '+money(order.total)+'*\nStatus: '+(i.claimedAt?'Menunggu verifikasi admin':'Belum diverifikasi')+'\n\n'+(order.total===0?payment:'*Metode pembayaran*\n'+payment)+'\n\n'+(i.payment.instructions?i.payment.instructions+'\n':'')+'Setelah '+(order.total===0?'siap melanjutkan':'transfer')+', ketik *SUDAH BAYAR '+i.code+'*'+(order.total===0?'':'. Kirim bukti transfer ke chat ini untuk diperiksa admin')+'. Admin akan memeriksa secara manual. Jangan transfer ulang jika sudah membayar.';
}
// New payment setup enables a direct pending invoice; unconfigured stores retain legacy quote flow.
async function prepareBuy(db:DB,id:string,bot:Bot,expected:BusinessSettings,index?:number,token?:string){
 try{return await db.transaction(async tx=>{
  const cfg=await getBusiness(tx);if(!sameBusiness(cfg,expected))return 'Katalog berubah. Ketik KATALOG kembali.';if(!isDirectModule(cfg.activeModule))return 'Modul ini menggunakan konsultasi. Ketik KATALOG lalu MINAT nomor.';
  const pending=await latestInvoice(tx,id);
  if(pending?.status==='pending')return 'Kak, masih ada invoice yang belum selesai. Berikut invoice sebelumnya:\n\n'+invoiceText(pending);
  const chosen=await tx.get<Selection>(key('selection',id)),valid=chosen&&correctRevision(chosen,cfg)&&chosen.expiresAt>=Date.now();
  let productId:string|undefined;
  if(index!==undefined){
   if(!valid||(token!==undefined&&chosen.token!==token))return 'Pilih produk terlebih dahulu, Kak. Ketik KATALOG.';
   productId=chosen.ids[index-1];
  }else{
   const focus=await tx.get<ProductFocus>(key('product-focus',id));
   if(focus&&correctRevision(focus,cfg)&&focus.expiresAt>Date.now())productId=focus.productId;
   if(!productId&&valid&&chosen.ids.length===1)productId=chosen.ids[0];
   if(!productId&&(!valid||!chosen.ids.length)){
    const rows=await productPage(tx,cfg.activeModule,101);
    const available=[...rows.values()].filter(p=>inModule(p,cfg.activeModule)&&productAvailable(p));
    if(rows.size<=100&&available.length===1)productId=available[0].id;
   }
  }
  if(!productId)return 'Produk mana yang ingin Kakak beli? Pilih Beli Sekarang pada kartu produk atau ketik BELI diikuti nomor produk.';
  const p=await tx.get<Product>(key('product',productId));if(!p||!inModule(p,cfg.activeModule)||!productAvailable(p))return 'Produk tidak tersedia. Ketik KATALOG lagi.';
  const cart=await tx.get<Cart>(catalogKey('cart',id,cfg.activeModule));
  if(cart?.items.length&&!(cart.items.length===1&&cart.items[0].productId===productId))return 'Keranjang memuat produk lain. Ketik KERANJANG untuk memeriksa sebelum melanjutkan.';
  if(!cart?.items.length)await tx.put(catalogKey('cart',id,cfg.activeModule),{customerId:id,items:[{productId,quantity:1}],updatedAt:Date.now()} satisfies Cart);
  const payment=await tx.get<PaymentSettings>('ec:payment');
  if(payment?.methods.length)return invoiceText(await createInvoice(tx,id,payment,bot.storeName??''));
  const quote=await cartQuote(tx,id),old=await tx.get<Quote>(catalogKey('quote',id,cfg.activeModule));
  const code=old&&correctRevision(old,cfg)&&old.expiresAt>Date.now()&&old.total===quote.total&&JSON.stringify(old.items)===JSON.stringify(quote.items)?old.token:crypto.randomUUID().slice(0,8);
  if(code!==old?.token)await tx.put(catalogKey('quote',id,cfg.activeModule),{moduleRevision:cfg.revision,token:code,expiresAt:Date.now()+10*60_000,...quote} satisfies Quote);
  await promoteCrmInTransaction(tx,id,'negotiation');
  return 'Baik, Kak. Berikut rincian pesanan:\n'+renderLines(quote.items)+'\nTotal: '+money(quote.total)+'\nKetik KONFIRMASI '+code+' untuk membuat pesanan (berlaku 10 menit). Belum ada pembayaran.';
 })}catch{return 'Pesanan belum dapat disiapkan. Periksa KERANJANG atau hubungi ADMIN.'}
}
function productDetails(p:Product,number:number){
 const cta='\n'+(p.demoUrl?'Ketik DEMO '+number+' untuk melihat demo. ':'')+(isDirectModule(productModule(p))?'Ketik BELI '+number+' untuk menyiapkan pesanan.':'Ketik MINAT '+number+' untuk konsultasi dengan admin.');return ('Detail produk: '+p.name+' — '+productPrice(p)+'\n'+availabilityLabel(p)+(digitalDetails(p)?'\n'+digitalDetails(p):'')+(p.description?'\n'+p.description:'')).slice(0,1800-cta.length)+cta;
}
async function editCart(db:DB,id:string,index:number,qty:number,token?:string){
 return db.transaction(async tx=>{
  const cfg=await getBusiness(tx);if(!isDirectModule(cfg.activeModule))return 'Modul ini menggunakan konsultasi. Ketik MINAT nomor.';
  const chosen=await tx.get<Selection>(key('selection',id));
  if(!chosen||!correctRevision(chosen,cfg)||chosen.expiresAt<Date.now()||(token!==undefined&&chosen.token!==token)||!chosen.ids[index-1])return 'Pilihan tidak tersedia. Ketik KATALOG lagi.';
  const productId=chosen.ids[index-1],cart=await tx.get<Cart>(catalogKey('cart',id,cfg.activeModule))??{customerId:id,items:[],updatedAt:0};
  const p=await tx.get<Product>(key('product',productId));
  if(!p||!inModule(p,cfg.activeModule))return 'Produk tidak tersedia.';
  const previous=cart.items.find(line=>line.productId===productId);
  if(qty===0){cart.items=cart.items.filter(line=>line.productId!==productId)}
  else{
   const total=(previous?.quantity??0)+qty;
   if(!productAvailable(p,total)||total>100)return 'Jumlah melebihi stok tersedia atau batas 100 unit.';
   if(!previous&&cart.items.length>=20)return 'Keranjang maksimal 20 produk berbeda.';
   if(previous)previous.quantity=total;
   else cart.items.push({productId,quantity:total});
  }
  cart.updatedAt=Date.now();await tx.put(catalogKey('cart',id,cfg.activeModule),cart);await tx.delete(catalogKey('quote',id,cfg.activeModule));
  if(qty>0)await promoteCrmInTransaction(tx,id,'negotiation');
  return qty===0?'Produk dihapus dari keranjang.':'Ditambahkan: '+p.name+' × '+qty+'. Ketik KERANJANG atau CHECKOUT.';
 });
}
async function prepareInquiry(db:DB,id:string,expected:BusinessSettings,index?:number,token?:string){
 try{return await db.transaction(async tx=>{
  const cfg=await getBusiness(tx);
  if(!sameBusiness(cfg,expected)||isDirectModule(cfg.activeModule))return 'Katalog berubah. Ketik KATALOG kembali.';
  const chosen=await tx.get<Selection>(key('selection',id));
  const valid=chosen&&correctRevision(chosen,cfg)&&chosen.expiresAt>=Date.now();
  if(index!==undefined&&(!valid||(token!==undefined&&chosen.token!==token)))return 'Pilihan tidak berlaku. Ketik KATALOG kembali.';
  const focus=await tx.get<ProductFocus>(key('product-focus',id));
  const productId=index!==undefined?chosen?.ids[index-1]:focus&&correctRevision(focus,cfg)&&focus.expiresAt>Date.now()?focus.productId:valid&&chosen.ids.length===1?chosen.ids[0]:undefined;
  if(!productId)return 'Pilih penawaran terlebih dahulu. Ketik KATALOG, lalu MINAT nomor atau ADMIN untuk konsultasi.';
  const p=await tx.get<Product>(key('product',productId));
  if(!p||!inModule(p,cfg.activeModule)||!productAvailable(p))return 'Penawaran tidak tersedia. Ketik KATALOG kembali.';
  await saveInquiry(tx,id,p,cfg);
  return 'Minat pada '+p.name+' tercatat. Admin dapat membantu konsultasi'+(cfg.activeModule==='property'?' atau survei':cfg.activeModule==='dealer'?' atau test drive':'')+'. Belum ada pesanan atau invoice. '+(cfg.activeModule==='finance'?'Jangan kirim dokumen identitas atau data rekening di chat. ':'')+'Chatbot dijeda sementara. Ketik BOT untuk kembali.';
 })}catch{return 'Permintaan belum tersimpan. Ketik ADMIN untuk bantuan.'}
}
export async function salesReply(db:DB,item:Incoming,config:GeminiConfig={},photos:CatalogPhoto[]=[],diagnostic?:(event:string,code?:number)=>Promise<void>,request=fetch,onHandoff?:()=>void):Promise<string|undefined>{
 const [rawBot,cfg]=await Promise.all([db.get<Bot>('ec:bot'),getBusiness(db)]);const original=rawBot??defaultBot;if(!original.enabled)return;
 const direct=isDirectModule(cfg.activeModule),bot=cfg.activeModule==='finance'?{...original,aiEnabled:false,aiMemory:false}:original;
 const assistantName=bot.assistantName?.trim()||(/\b(?:perkenalkan\s+)?saya\s+([\p{L}\p{N}][\p{L}\p{N} -]{0,30}?)\s+(?:assistant|asisten)(?:\s+AI)?\b/iu.exec(bot.welcome)?.[1]??'');
 const id=customerIdOf(item),memoryId=memoryCustomer(id,cfg.activeModule),input=norm(item.text),faq=()=>db.get<FAQ[]>(faqKey(cfg.activeModule)).then(rows=>rows??[]);
 const help=direct?SALES_HELP:'Perintah: KATALOG, KATEGORI, LANJUT, CARI nama, FOTO nomor, DETAIL nomor, MINAT nomor, ADMIN.';
 let aiAttempted=false,missStyle:MissStyle|undefined;
 const renderCatalog=async(query='',forcePhotos=false,forceText=false,category?:string,cursor?:string)=>{await promoteCrm(db,id,'interested');return catalog(db,id,bot,cfg,{query,forcePhotos,forceText,category,cursor},photos,async available=>{
  const custom=configuredCatalogMiss(bot,available);if(custom){await diagnostic?.('catalog_reply_custom');return custom}
  let style=missStyle;
  // Natural-language classification already carries a choice. Do not spend
  // another request or retry after failure. Direct commands may use one
  // synthetic, bounded style-selection request only when no item matches.
  if(bot.aiEnabled&&!aiAttempted&&config.GEMINI_API_KEY?.trim()&&await reserveAI(db)){
   const result=await chooseCatalogMissStyle(config,bot.aiTone,available,request);
   if(result.ok)style=result.style;else{await aiCooldown(db,result.code);await diagnostic?.('ai_catalog_polish_'+result.reason,result.code)}
  }
  if(bot.aiEnabled)await diagnostic?.(style?'ai_catalog_polished':'catalog_polish_local');
  return catalogMiss(available,style??(bot.aiTone==='professional'?'professional':bot.aiTone==='casual'?'concise':'warm'),bot);
 });};
 const hk=key('handoff',id);
 const escalate=async(fallback:string)=>{
  const h=await requestHandoff(db,id,'fallback');
  if(!h)return fallback||undefined;
  onHandoff?.();await diagnostic?.('handoff_fallback');
  return (fallback||bot.handoffReply?.trim()||'Maaf, Kak. Admin kami akan membantu.')+'\nChatbot dijeda sementara. Ketik BOT untuk kembali.';
 };
 // Explicit payment reports are recorded even during handoff, never sent to AI.
 const paid=/^(?:sudah\s+bayar|konfirmasi\s+pembayaran)(?:\s+(inv-(?:[0-9]{8}|[a-f0-9]{16})))?[.!]?$/.exec(paymentInput(item.text));
 if(paid){
  const order=await claimInvoice(db,id,paid[1]);
  if(!order?.invoice)return 'Invoice tidak ditemukan untuk chat ini, Kak. Silakan hubungi ADMIN.';
  if(order.status==='cancelled')return 'Invoice sudah dibatalkan. Jangan transfer; hubungi admin jika sudah membayar.';
  if(order.status==='confirmed'||order.status==='processing'||order.status==='fulfilled')return 'Invoice '+order.invoice.code+' sudah diverifikasi admin. Status: '+orderStatusLabel(order.status)+'.';
  onHandoff?.();
  const name=(await db.get<Customer>(key('customer',id)))?.name?.trim();
  await diagnostic?.('payment_confirmation_received');
  return 'Terima kasih, Kak'+(name?' '+name:'')+'! 😊\n\nKonfirmasi pembayaran untuk invoice *'+order.invoice.code+'* akan saya teruskan ke Admin untuk segera memeriksa pembayaran Kakak. Mohon ditunggu ya.';
 }
 if(/^(?:sudah\s+bayar|konfirmasi\s+pembayaran)\b/.test(paymentInput(item.text)))return 'Ketik SUDAH BAYAR diikuti kode INV pada invoice Anda, atau ketik INVOICE untuk melihat tagihan.';
 if(/^(?:invoice|tagihan|status pesanan|status order)$/.test(input)){
  const order=await latestInvoice(db,id);
  if(order?.status==='pending')return invoiceText(order);
  return order?.invoice?'Invoice '+order.invoice.code+'\nTotal: '+money(order.total)+'\nStatus: '+orderStatusLabel(order.status)+'.':'Belum ada invoice aktif, Kak. Ketik KATALOG untuk memilih produk.';
 }

 const manualHandoff=async()=>{
  const h=await requestHandoff(db,id,'manual');if(!h)return 'Nomor ini terdaftar sebagai admin. Gunakan nomor pelanggan lain untuk menguji handoff.';onHandoff?.();
  return (bot.handoffReply?.trim()||'Permintaan admin tercatat. Chatbot dijeda untuk chat ini.')+' Ketik BOT untuk kembali ke chatbot.';
 };
 if(/^(?:(?:(?:saya|aku|kak) |(?:mau|ingin|boleh|bisa|tolong|minta) |(?:langsung|dong) )*(?:(?:hubungi|hubungin|sambungkan(?: saya)?(?: ke| dengan)?|(?:bicara|ngobrol|chat)(?: dengan| sama| ke)?|minta|panggil|ketemu) )?(?:admin|cs|customer service|operator|agent manusia|agen manusia)(?: (?:dong|ya|aja|tolong|langsung|kak))*)[.!?]?$/.test(input))return manualHandoff();
 if(input==='bot'){await db.delete(hk);return 'Chatbot siap membantu kembali. Ketik KATALOG untuk melihat produk.'}
 if(input==='lupa chat'){for(const module of Object.keys(MODULES) as ModuleId[])await forgetMemory(db,memoryCustomer(id,module));await db.delete(key('product-focus',id));return 'Memori singkat AI untuk chat ini dihapus dan dinonaktifkan. Inbox dan pesanan tetap tersimpan.'}
 const handoff=await db.get<Handoff>(hk);if(handoff?.alerts?.some(a=>canAutoRetryHandoff(a)))onHandoff?.();if(handoff&&handoff.paused!==false)return;
 if(isNameCommand(item.text)||(isBareNameCandidate(item.text)&&!/^(?:beli|checkout|keranjang|konfirmasi|batal|katalog|kategori|lanjut|admin|menu|bot)$/i.test(input))){const named=await crmNameCommand(db,id,item.text,assistantName);if(named!==undefined)return named;}
 if(input==='ingat chat'){
  if(!bot.aiEnabled||!bot.aiMemory)return 'Memori AI belum diaktifkan oleh toko.';
  return 'Untuk menyetujui penyimpanan hingga tiga potongan pertanyaan selama 30 menit dan pengirimannya ke Gemini, ketik SETUJU INGAT CHAT. Jangan kirim data pribadi. Ketik LUPA CHAT untuk menonaktifkan.';
 }
 if(input==='setuju ingat chat'&&bot.aiEnabled&&bot.aiMemory){await enableMemory(db,memoryId);return 'Memori AI aktif selama 30 menit. Ketik LUPA CHAT kapan saja.'}
 if(isCrmGreeting(input)){const welcome=await crmWelcome(db,id,bot.welcome,true,assistantName);return bot.aiEnabled?welcome:(welcome+'\n\n'+help).slice(0,2000)}
 if(['menu','start','bantuan'].includes(input))return (await crmWelcome(db,id,bot.welcome)+'\n\n'+help).slice(0,2000);
 const button=parseCatalogAction(input);
 if(button?.action==='add')return editCart(db,id,button.number,button.quantity,button.token);
 const inquiry=/^(?:minat|konsultasi|survei|test drive|booking)(?:\s+([1-8]))?$/.exec(input);
 if(!direct&&(inquiry||button?.action==='buy'||/^beli(?: sekarang|\s+[1-8])?[.!]?$/.test(input)||/^(?:(?:saya|aku) )?(?:mau|ingin|jadi) beli[.!]?$/.test(input))){
  const reply=await prepareInquiry(db,id,cfg,button?.action==='buy'?button.number:inquiry?.[1]?Number(inquiry[1]):/^beli [1-8]$/.test(input)?Number(input.slice(-1)):undefined,button?.action==='buy'?button.token:undefined);onHandoff?.();return reply;
 }
 if(!direct&&/^(?:keranjang|kembali ke keranjang|checkout|konfirmasi|batal|batalkan|tambah|pilih|hapus|ubah)\b/.test(input))return 'Modul ini tidak menggunakan keranjang atau checkout. '+help;
 const buy=/^beli\s+([1-8])$/.exec(input);
 if(button?.action==='buy'||buy||/^(?:(?:oke[, ]+|baik[, ]+)?(?:saya |aku )?(?:mau |ingin |jadi )?beli(?: sekarang)?)[.!]?$/.test(input)){const reply=await prepareBuy(db,id,cfg,button?.action==='buy'?button.number:buy?Number(buy[1]):undefined,button?.action==='buy'?button.token:undefined);if(reply.startsWith('✅ '))onShoppingButtons?.([{id:'waec:continue',text:'Belanja Lagi'},{id:'waec:cart',text:'Keranjang'},{id:'waec:checkout',text:'Checkout'}]);return reply;}
 const demo=/^demo(?:\s+([1-8]))?$/.exec(input);
 if(button?.action==='demo'||demo||/^(?:boleh |mau |saya mau )?(?:lihat|coba|minta) demo[.!?]?$/.test(input)){
  const chosen=await db.get<Selection>(key('selection',id)),number=button?.action==='demo'?button.number:demo?.[1]?Number(demo[1]):chosen?.ids.length===1?1:0;
  if(!chosen||!correctRevision(chosen,cfg)||chosen.expiresAt<Date.now()||(button?.action==='demo'&&chosen.token!==button.token)||!chosen.ids[number-1])return 'Pilih produk untuk melihat demo. Ketik KATALOG, lalu DEMO diikuti nomor produk.';
  const p=await db.get<Product>(key('product',chosen.ids[number-1]));if(p&&inModule(p,cfg.activeModule)&&productAvailable(p))await promoteCrm(db,id,'interested');return p&&inModule(p,cfg.activeModule)&&productAvailable(p)&&p.demoUrl?'Demo '+p.name+': '+p.demoUrl:'Demo belum tersedia. Ketik ADMIN untuk informasi.';
 }
 const detail=/^detail(?:\s+([1-8]))?$/.exec(input),photo=/^foto\s+([1-8])$/.exec(input);
 if(detail||photo||button?.action==='detail'){
  const chosen=await db.get<Selection>(key('selection',id)),number=button?.action==='detail'?button.number:detail?.[1]?Number(detail[1]):photo?Number(photo[1]):chosen?.ids.length===1?1:0;
  if(!chosen||!correctRevision(chosen,cfg)||chosen.expiresAt<Date.now()||(button&&chosen.token!==button.token)||!chosen.ids[number-1])return 'Pilihan tidak tersedia. Ketik KATALOG, lalu DETAIL diikuti nomor produk.';
  const p=await db.get<Product>(key('product',chosen.ids[number-1]));
  if(!p||!inModule(p,cfg.activeModule)||!productAvailable(p))return 'Produk tidak tersedia.';
  await promoteCrm(db,id,'interested');
  // One full text response only after a detail action, without resending the photo.
  if(detail||button?.action==='detail'){await db.put(key('product-focus',id),{moduleRevision:cfg.revision,productId:p.id,expiresAt:Date.now()+PRODUCT_FOCUS_TTL} satisfies ProductFocus);return productDetails(p,number);}
  if(bot.catalogImages&&p.hasImage)photos.push({productId:p.id,number,moduleRevision:cfg.revision,inquiry:!direct});
  return number+'. '+p.name+' — '+productPrice(p)+'\nKetik DETAIL '+number+' untuk informasi lengkap.'+(bot.catalogImages&&p.hasImage?'':' Foto belum tersedia.');
 }
 const add=/^(?:tambah|pilih)\s+([1-8])\s+([1-9]\d{0,2})$/.exec(input);
 if(add){const qty=Number(add[2]);return qty>100?'Jumlah maksimal 100 unit.':editCart(db,id,Number(add[1]),qty)}
 const cartEdit=/^(?:ubah\s+([1-9]|1[0-9]|20)\s+([1-9][0-9]{0,2})|hapus keranjang\s+([1-9]|1[0-9]|20))$/.exec(input);
 if(cartEdit&&direct)return db.transaction(async tx=>{
  if(!sameBusiness(cfg,await getBusiness(tx)))return 'Katalog berubah. Ketik KERANJANG kembali.';
  const ck=catalogKey('cart',id,cfg.activeModule),cart=await tx.get<Cart>(ck),index=Number(cartEdit[1]??cartEdit[3])-1;
  const line=cart?.items[index];if(!cart||!line)return 'Nomor tidak tersedia. Ketik KERANJANG.';
  if(cartEdit[3])cart.items.splice(index,1);
  else{const qty=Number(cartEdit[2]),p=await tx.get<Product>(key('product',line.productId));if(qty>100||!p||!inModule(p,cfg.activeModule)||!productAvailable(p,qty))return 'Jumlah melebihi stok atau batas 100 unit.';line.quantity=qty;}
  cart.updatedAt=Date.now();await tx.put(ck,cart);await tx.delete(catalogKey('quote',id,cfg.activeModule));return 'Keranjang diperbarui. Ketik KERANJANG, BELANJA LAGI atau CHECKOUT.';
 });
 const remove=/^hapus\s+([1-8])$/.exec(input);if(remove)return editCart(db,id,Number(remove[1]),0);
 if(input==='keranjang'||input==='kembali ke keranjang'||input==='checkout'){
  try{const reply=await db.transaction(async tx=>{
   if(!sameBusiness(cfg,await getBusiness(tx)))return 'Katalog berubah. Ketik KATALOG kembali.';
   if(input==='checkout'){
    const prior=await latestInvoice(tx,id);if(prior?.status==='pending')return invoiceText(prior);
    const payment=await tx.get<PaymentSettings>('ec:payment');if(!payment?.methods.length)return 'Metode pembayaran belum tersedia. Hubungi ADMIN. Keranjang tetap tersimpan.';
   }
   const quote=await cartQuote(tx,id),summary=renderLines(quote.items)+'\nTotal produk: '+money(quote.total);
   if(summary.length>1500)return 'Keranjang terlalu panjang untuk diringkas dalam satu pesan. Hubungi admin untuk memastikan rincian dan total pesanan.';
   if(input==='kembali ke keranjang')await tx.delete(catalogKey('quote',id,cfg.activeModule));
   if(input!=='checkout')return ('🛒 Keranjang:\n'+quote.items.map((line,i)=>(i+1)+'. '+line.name+' × '+line.quantity+' — '+money(line.subtotal)).join('\n')+'\n\nTotal produk: '+money(quote.total)+'\n\nUBAH nomor jumlah / HAPUS KERANJANG nomor\nBELANJA LAGI / CHECKOUT').slice(0,2000);
   if(quote.items.reduce((n,line)=>n+line.name.length+60,0)>950)return 'Pesanan terlalu panjang untuk satu invoice. Kurangi produk atau hubungi ADMIN.';
   const token=crypto.randomUUID().slice(0,8);
   await tx.put(catalogKey('quote',id,cfg.activeModule),{moduleRevision:cfg.revision,token,expiresAt:Date.now()+10*60_000,...quote} satisfies Quote);
   await promoteCrmInTransaction(tx,id,'negotiation');
   // Keep the confirmation command even for long carts.
   return 'Konfirmasi pesanan:\n'+summary+'\n\nApakah pesanan Kakak sudah sesuai?\n\nKetik *KONFIRMASI PESANAN* dalam 10 menit untuk membuat invoice.\nKEMBALI KE KERANJANG — periksa atau ubah pesanan\nBATALKAN CHECKOUT — kembali tanpa invoice.';
  });if(reply.startsWith('Konfirmasi pesanan:')){const q=await db.get<Quote>(catalogKey('quote',id,cfg.activeModule));if(q&&correctRevision(q,cfg)&&q.expiresAt>Date.now())onShoppingButtons?.([{id:'waec:confirm:'+q.token,text:'Konfirmasi Pesanan'},{id:'waec:back:'+q.token,text:'Kembali ke Keranjang'},{id:'waec:cancel:'+q.token,text:'Batalkan Checkout'}]);}else if(reply.startsWith('🛒 Keranjang:'))onShoppingButtons?.([{id:'waec:continue',text:'Belanja Lagi'},{id:'waec:checkout',text:'Checkout'}]);return reply}catch{return 'Keranjang kosong atau stok berubah. Ketik KATALOG untuk memilih produk lagi.'}
 }
 const quoteNavigation=/^(kembali ke keranjang|batalkan checkout)\s+([a-f0-9]{8})$/.exec(input);
 if(quoteNavigation&&direct)return db.transaction(async tx=>{
  if(!sameBusiness(cfg,await getBusiness(tx)))return 'Katalog berubah. Ketik KATALOG.';
  const qk=catalogKey('quote',id,cfg.activeModule),q=await tx.get<Quote>(qk);
  if(!q||!correctRevision(q,cfg)||q.token!==quoteNavigation[2]||q.expiresAt<Date.now())return 'Pilihan checkout sudah tidak berlaku. Ketik KERANJANG atau CHECKOUT.';
  await tx.delete(qk);return 'Checkout dibatalkan. Keranjang tetap tersimpan. Ketik KERANJANG untuk memeriksa atau BELANJA LAGI.';
 });
 const confirm=/^konfirmasi(?:\s+pesanan|\s+([a-f0-9]{8}))$/.exec(input);
 if(confirm){
  try{const order=await db.transaction(async tx=>{
   const current=await getBusiness(tx);if(!sameBusiness(cfg,current))throw Error('Module changed');
   const quote=await tx.get<Quote>(catalogKey('quote',id,current.activeModule));
   const token=confirm[1]??quote?.token;
   if(!token){const prior=await latestInvoice(tx,id);if(prior?.status==='pending')return prior;throw Error('No active quote');}
   const ik=catalogKey('checkout',id,current.activeModule)+':chat-'+token;
   const existing=await tx.get<string>(ik);if(existing){const old=await tx.get<Order>(key('order',existing));if(!old?.invoice||old.customerId!==id)throw Error('Order unavailable');return old;}
   const actual=await cartQuote(tx,id,current);
   if(!quote||!correctRevision(quote,current)||quote.token!==token||quote.expiresAt<Date.now()||quote.total!==actual.total||JSON.stringify(quote.items)!==JSON.stringify(actual.items))throw Error('Quote changed');
   const payment=await tx.get<PaymentSettings>('ec:payment');if(!payment?.methods.length)throw Error('Payment unavailable');
   if((await latestInvoice(tx,id))?.status==='pending')throw Error('Pending invoice');
   const created=await createInvoice(tx,id,payment,bot.storeName??'');await tx.put(ik,created.id);return created;
  });onHandoff?.();return order.status==='pending'?invoiceText(order):'Invoice '+order.invoice!.code+' — '+orderStatusLabel(order.status)+'.';}
  catch{return 'Konfirmasi tidak berlaku atau stok/harga berubah. Ketik CHECKOUT lagi.'}
 }
 if(input==='batal'||input==='batal checkout'||input==='batalkan checkout'){await db.delete(catalogKey('quote',id,cfg.activeModule));return 'Konfirmasi pesanan dibatalkan. Keranjang tetap tersimpan.'}
 if(/^(?:tambah|pilih|hapus|konfirmasi)\b/.test(input))return help;
 if(input==='belanja lagi'){await db.delete(catalogKey('quote',id,cfg.activeModule));return renderCatalog('');}
 if(input==='kategori'||input==='lihat kategori')return listCategories(db,cfg);
 const categoryCommand=/^kategori\s+(.{1,80})$/.exec(input);
 if(categoryCommand)return renderCatalog('',false,false,categoryCommand[1]);
 if(/^(?:lanjut|lihat lainnya|produk berikutnya)$/.test(input)){
  const selected=await db.get<Selection>(key('selection',id));
  if(!selected?.page||!correctRevision(selected,cfg)||selected.expiresAt<Date.now())return 'Silakan buka KATALOG kembali, Kak, untuk melihat pilihan produk.';
  if(!selected.nextCursor)return 'Itu semua pilihan yang tersedia, Kak. Ketik KATEGORI untuk melihat pilihan lain.';
  const p=selected.page;return renderCatalog(p.query,p.forcePhotos,p.forceText,p.category,selected.nextCursor);
 }
 if(input==='katalog teks')return renderCatalog('',false,true);
 if(/^katalog\s+foto$/.test(input))return renderCatalog('',true);
 if(/^(?:katalog|produk|catalog|ada produk apa(?: saja)?\??|lihat katalog)$/.test(input))return renderCatalog();
 const search=(bot.aiEnabled||!direct?/^cari\s+(.{1,120})$/:/^(?:cari|produk|harga|ada)\s+(.{1,120})$/).exec(input);if(search)return renderCatalog(search[1]);
 const answer=findFaq(await faq(),input);if(answer)return answer.answer;
 if(bot.aiEnabled||!direct){
  aiAttempted=true;
  const fallback=bot.fallback||'Maaf Kak, saya belum bisa menjawab dengan tepat. Ketik KATALOG untuk melihat produk atau hubungi admin.';
  if(!isSafeAiText(item.text)){await diagnostic?.('ai_sensitive_skipped');return cfg.activeModule==='finance'?manualHandoff():escalate(fallback)}
  const products=[...(await productPage(db,cfg.activeModule,100)).values()].filter(p=>inModule(p,cfg.activeModule)&&productAvailable(p));
  const selection=await db.get<Selection>(key('selection',id));
  const selectedProducts=selection&&correctRevision(selection,cfg)&&selection.expiresAt>Date.now()?(await Promise.all(selection.ids.slice(0,8).map(pid=>db.get<Product>(key('product',pid))))).filter((p):p is Product=>!!p&&inModule(p,cfg.activeModule)&&productAvailable(p)):[];
  const focus=await db.get<ProductFocus>(key('product-focus',id));
  const focused=focus&&correctRevision(focus,cfg)&&focus.expiresAt>Date.now()?await db.get<Product>(key('product',focus.productId)):undefined;
  const activeFocus=focused&&inModule(focused,cfg.activeModule)&&productAvailable(focused)?focused:undefined;
  const all=[...new Map([...selectedProducts,...(activeFocus?[activeFocus]:[]),...products].map(p=>[p.id,p])).values()];
  const field=questionField(input),named=namedProducts(all,input),ref=onlyRefersToProduct(input);
  const current=activeFocus?[activeFocus]:selectedProducts;
  const clarify=()=> 'Kakak ingin mengetahui produk yang mana? '+(named.length>1?named:current).slice(0,5).map(p=>p.name).join(', ')+'. Boleh sebutkan nama produknya, ya.';
  const grounded=async(p:Product,f:ProductField,excerpt?:string)=>{
   // Read live data again; a model cannot invent a product, price or transaction.
   const fresh=await db.get<Product>(key('product',p.id));
   if(!fresh||!inModule(fresh,cfg.activeModule)||!productAvailable(fresh)||!sameBusiness(cfg,await getBusiness(db)))return 'Maaf, Kak. Produk tersebut tidak tersedia saat ini.';
   await db.put(key('product-focus',id),{moduleRevision:cfg.revision,productId:fresh.id,expiresAt:Date.now()+PRODUCT_FOCUS_TTL} satisfies ProductFocus);
   await promoteCrm(db,id,'interested');
   await diagnostic?.('product_knowledge_reply');
   return productAnswer(fresh,f,bot,excerpt);
  };
  if(field&&named.length===1)return grounded(named[0],field);
  if(field&&ref&&current.length===1)return grounded(current[0],field);
  if(field&&(named.length>1||(ref&&current.length>1)))return clarify();
  const localQuery=localShoppingQuery(all,input);
  const recover=async()=>{if(localQuery!==undefined){await diagnostic?.('ai_catalog_fallback');return renderCatalog(localQuery)}return escalate(fallback)};
  if(!bot.aiEnabled)return localQuery!==undefined?renderCatalog(localQuery):cfg.activeModule==='finance'?manualHandoff():recover();
  if(!config.GEMINI_API_KEY?.trim()){await diagnostic?.('ai_missing_key');return recover()}
  if(!(await reserveAI(db))){await diagnostic?.('ai_local_limit');return recover()}
  const selected=current.map(p=>p.name);
  // Rank explicit/name/category/description matches and the current product first.
  const terms=tokenize(input).filter(w=>!referringWords.has(w));
  const ranked=[...all].sort((a,b)=>{
   const score=(p:Product)=>(named.some(x=>x.id===p.id)?1000:0)+(current.some(x=>x.id===p.id)?100:0)+terms.filter(t=>norm(p.name+' '+p.category+' '+p.description).includes(t)).length;
   return score(b)-score(a);
  });
  const faqs=await faq();
  const history=bot.aiMemory?await readMemory(db,memoryId):[];
  const result=await converse(item.text,config,{history,storeName:bot.storeName,assistantName:bot.assistantName,tone:bot.aiTone,systemPrompt:bot.aiSystemPrompt,salesInstructions:bot.aiSalesInstructions,closingInstructions:bot.aiClosingInstructions,checkout:direct,productProfiles:ranked.slice(0,8).map(productProfile),products:ranked.map(p=>p.name+(p.category?' / '+p.category:'')+(p.digitalType?' / '+p.digitalType:'')),faq:faqs.map(f=>f.question),selected},request);
  if(!result.ok){await aiCooldown(db,result.code);await diagnostic?.('ai_'+result.reason,result.code);return recover()}
  if(bot.aiMemory)await rememberTurn(db,memoryId,item.text);
  await diagnostic?.('ai_reply_ready');
  const intent=result.intent;missStyle=intent.missStyle;
  if(intent.kind==='catalog')return renderCatalog(localQuery??'');
  if(intent.kind==='search'&&intent.query){const exact=all.filter(p=>norm(p.name)===norm(intent.query));if(field&&exact.length===1)return grounded(exact[0],field);if(searchProducts(products,intent.query).length||localQuery===undefined)return renderCatalog(intent.query);return recover()}
  if(intent.kind==='product'&&intent.query){
   const matches=all.filter(p=>norm(p.name)===norm(intent.query));
   if(matches.length===1)return grounded(matches[0],intent.field??field??'description',intent.excerpt);
   if(matches.length>1)return clarify();
   await diagnostic?.('product_knowledge_unmatched');return recover();
  }
  if(intent.kind==='faq'&&intent.query){const match=findFaq(faqs,intent.query);if(match)return match.answer}
  if(intent.kind==='handoff')return manualHandoff();
  if(intent.kind==='chat'&&intent.reply&&localQuery===undefined){
   // Gemini may generate a referral without classifying the intent as unknown.
   // Route an actual referral through the same durable handoff mechanism.
   if(/(?:hubungi|menghubungi|hubungin|sambungkan|mengalihkan|teruskan|meneruskan|menunggu|menunggu bantuan|meminta bantuan)\s+(?:(?:tim|ke|dengan|bantuan)\s+)*(?:admin|cs|customer service|operator)|(?:admin|tim kami|customer service)\s+(?:kami\s+)?akan\s+(?:segera\s+)?(?:membantu|menghubungi|menjawab|menindaklanjuti)|(?:belum|tidak)\s+(?:bisa|dapat|mampu)\s+(?:menjawab|memahami)/i.test(intent.reply))return escalate(fallback);
   if((bot.fallback?.trim()&&norm(intent.reply)===norm(bot.fallback))||/(?:belum|tidak)\s+(?:diberi|diberikan|memiliki|mempunyai)\s+(?:kewenangan|wewenang|otoritas)|(?:mohon|harap|silakan)\s+tunggu\s+(?:untuk\s+)?(?:dibalas|dijawab|dihubungi)\s+(?:oleh\s+)?(?:admin|cs|customer service)/i.test(intent.reply))return escalate(fallback);
   return intent.reply;
  }
  if(intent.kind==='unknown')await diagnostic?.('ai_intent_unknown');
  return recover();
 }
 return escalate(bot.fallback);
}
