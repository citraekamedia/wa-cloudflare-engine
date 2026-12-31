import {effectivePrice} from './pricing.ts';
// Dedicated installation: exactly one active catalog mode. Old products
// without a module are digital. No migration or destructive data rewrite.
import type {DB,Product} from './commerce.ts';
import type {FollowSettings} from './followup.ts';
export const MODULES={
 digital:{label:'Produk Digital',item:'produk digital',checkout:true,fields:[]},
 retail:{label:'Retail / Fisik',item:'produk retail',checkout:true,fields:[['sku','SKU / kode barang'],['brand','Merek'],['variant','Varian / ukuran'],['unit','Satuan'],['condition','Kondisi'],['shipping','Informasi pengiriman']]},
 property:{label:'Properti',item:'properti',checkout:false,fields:[['propertyType','Tipe properti'],['listingType','Jual / sewa'],['location','Lokasi'],['landArea','Luas tanah'],['buildingArea','Luas bangunan'],['bedrooms','Kamar tidur'],['certificate','Sertifikat / legalitas'],['condition','Kondisi']]},
 dealer:{label:'Dealer / Otomotif',item:'kendaraan',checkout:false,fields:[['brand','Merek'],['model','Model / tipe'],['year','Tahun'],['condition','Baru / bekas'],['transmission','Transmisi'],['mileage','Kilometer'],['location','Lokasi unit']]},
 finance:{label:'Finance / Pembiayaan',item:'layanan pembiayaan',checkout:false,fields:[['provider','Penyedia resmi'],['financeType','Jenis layanan'],['tenor','Informasi tenor'],['requirements','Syarat umum'],['terms','Informasi biaya / ketentuan']]},
 services:{label:'Jasa / Service',item:'layanan jasa',checkout:false,fields:[['package','Paket layanan'],['serviceArea','Area layanan'],['duration','Durasi / estimasi'],['booking','Cara membuat janji']]},
 restaurant:{label:'Restoran / Kuliner',item:'menu makanan dan minuman',checkout:true,fields:[['menuType','Jenis menu'],['portion','Porsi / ukuran'],['ingredients','Komposisi'],['allergens','Informasi alergen'],['serving','Makan di tempat / bawa pulang'],['preparation','Estimasi penyajian']]},
 clinic:{label:'Klinik / Kesehatan',item:'layanan klinik',checkout:false,fields:[['serviceType','Jenis layanan'],['specialty','Spesialisasi'],['location','Lokasi klinik'],['schedule','Jadwal layanan'],['booking','Cara pendaftaran']]},
 pharmacy:{label:'Apotek',item:'produk apotek',checkout:false,fields:[['productType','Jenis produk'],['dosageForm','Bentuk sediaan'],['package','Kemasan'],['registration','Nomor izin edar'],['prescription','Ketentuan resep'],['pharmacist','Informasi konsultasi apoteker']]},
 beauty:{label:'Salon / Kecantikan',item:'layanan kecantikan',checkout:false,fields:[['serviceType','Jenis perawatan'],['duration','Durasi'],['location','Lokasi'],['booking','Cara reservasi']]},
 education:{label:'Pendidikan / Pelatihan',item:'program pendidikan',checkout:false,fields:[['program','Program'],['level','Tingkat'],['schedule','Jadwal'],['duration','Durasi'],['registration','Cara pendaftaran']]},
 travel:{label:'Travel / Pariwisata',item:'paket perjalanan',checkout:false,fields:[['destination','Tujuan'],['duration','Durasi'],['schedule','Jadwal'],['includes','Fasilitas'],['booking','Cara reservasi']]},
 general:{label:'Lainnya / Umum',item:'penawaran',checkout:false,fields:[['specification','Spesifikasi'],['location','Lokasi / jangkauan'],['terms','Ketentuan']]}
} as const;
export type ModuleId=keyof typeof MODULES;
export type PriceMode='fixed'|'from'|'ask';
export type BusinessSettings={activeModule:ModuleId;revision:number;unified?:boolean};
type Store=DurableObjectStorage|DurableObjectTransaction;
const KEY='ec:business-module';
export const defaultBusiness:BusinessSettings={activeModule:'digital',revision:0};
export const isModule=(v:unknown):v is ModuleId=>typeof v==='string'&&Object.hasOwn(MODULES,v);
export const productModule=(p:Pick<Product,'module'>):ModuleId=>p.module??'digital';
export const isDirectModule=(id:ModuleId)=>MODULES[id].checkout;
export const moduleItem=(id:ModuleId)=>MODULES[id].item;
export const modulePrefix=(module:ModuleId)=>module==='digital'?'ec:product:':'ec:product:zmod-'+module+'-';
export const productIdFor=(module:ModuleId)=>module==='digital'?crypto.randomUUID():'zmod-'+module+'-'+crypto.randomUUID();
export function catalogKey(kind:'cart'|'quote'|'checkout',customerId:string,module:ModuleId){return 'ec:'+kind+':'+customerId+(module==='digital'?'':':'+module)}
export const faqKey=(module:ModuleId)=>module==='digital'?'ec:faq':'ec:faq:'+module;
export const memoryCustomer=(id:string,module:ModuleId)=>module==='digital'?id:id+':'+module;
export const getBusiness=async(db:Store)=>await db.get<BusinessSettings>(KEY)??defaultBusiness;
export async function ensureUnifiedCatalog(db:DB){await db.transaction(async tx=>{const old=await getBusiness(tx);if(!old.unified)await tx.put(KEY,{...old,unified:true})})}
export const correctRevision=(value:{moduleRevision?:number}|undefined,cfg:BusinessSettings)=>!!value&&(value.moduleRevision??0)===cfg.revision;
export const sameBusiness=(a:BusinessSettings,b:BusinessSettings)=>a.activeModule===b.activeModule&&a.revision===b.revision&&!!a.unified===!!b.unified;
export const visibleProduct=(p:Product,cfg:BusinessSettings)=>!!cfg.unified||productModule(p)===cfg.activeModule;
export const checkoutEnabled=(cfg:BusinessSettings)=>!!cfg.unified||isDirectModule(cfg.activeModule);
export const cartModule=(cfg:BusinessSettings):ModuleId=>cfg.unified?'digital':cfg.activeModule;
export const purchasable=(p:Product,cfg:BusinessSettings)=>visibleProduct(p,cfg)&&isDirectModule(productModule(p));
export async function visibleProductPage(db:Store,cfg:BusinessSettings,limit:number,cursor?:string){
 if(!cfg.unified)return productPage(db,cfg.activeModule,limit,cursor);
 const prefix='ec:product:';if(cursor&&!cursor.startsWith(prefix))throw Error('Invalid product cursor');
 return db.list<Product>({prefix,limit,...(cursor?{startAfter:cursor}:{})});
}
export function productPrice(p:Product){
 if(p.priceMode==='ask')return productModule(p)==='finance'?'Info biaya: hubungi admin':'Harga: hubungi admin';
 const effective=effectivePrice(p),amount=(effective<p.price?'~Rp'+p.price.toLocaleString('id-ID')+'~ → ':'')+'Rp'+effective.toLocaleString('id-ID');
 const label=productModule(p)==='finance'?'Info biaya '+(p.priceMode==='from'?'mulai ':'')+amount:p.priceMode==='from'?'Mulai '+amount:amount;
 if(effective>=p.price)return label;
 const saved=p.price-effective,percent=p.discountType==='percent'?p.discountValue:Math.round(saved/p.price*100),date=(v:number)=>new Date(v).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
 const period=p.promoStart&&p.promoEnd?date(p.promoStart)+' – '+date(p.promoEnd):p.promoEnd?'hingga '+date(p.promoEnd):p.promoStart?'sejak '+date(p.promoStart):'';
 return label+' · Diskon '+percent+'% · Hemat Rp'+saved.toLocaleString('id-ID')+(period?' · Promo '+period+' WIB':'');
}
export function moduleDetails(p:Product){
 return MODULES[productModule(p)].fields.map(([key,label])=>p.details?.[key]?.trim()?label+': '+p.details[key].trim():'').filter(Boolean).join('\n');
}
export function validateModuleDetails(module:ModuleId,input:unknown):Record<string,string>|undefined{
 if(input===undefined)return {};
 if(!input||typeof input!=='object'||Array.isArray(input))return;
 const record=input as Record<string,unknown>,keys=new Set<string>(MODULES[module].fields.map(([key])=>key));
 if(Object.keys(record).some(k=>!keys.has(k)))return;
 const result:Record<string,string>={};
 for(const k of keys){const v=record[k];if(v===undefined)continue;if(typeof v!=='string'||v.length>160||/[\x00-\x1f\x7f]/.test(v))return;const trimmed=v.trim();if(trimmed)result[k]=trimmed}
 return result;
}
// Digital UUID keys precede all new zmod-* keys. Filtering also protects
// against inconsistent older records in tests or legacy imports.
export async function productPage(db:Store,module:ModuleId,limit:number,cursor?:string){
 const prefix=modulePrefix(module);
 if(cursor&&(!cursor.startsWith(prefix)||(module==='digital'&&cursor.startsWith('ec:product:zmod-'))))throw Error('Invalid product cursor');
 return db.list<Product>({prefix,limit,...(module==='digital'?{end:'ec:product:zmod-'}:{}),...(cursor?{startAfter:cursor}:{})});
}
export async function changeBusiness(db:DB,module:ModuleId,unified?:boolean){
 return db.transaction(async tx=>{
  const old=await getBusiness(tx);if(old.activeModule===module&&(unified===undefined||!!old.unified===unified))return {settings:old,clearedFollowups:0,followupDisabled:false};
  const next:BusinessSettings={activeModule:module,revision:old.revision+1,...(unified??old.unified?{unified:true}:{})};
  const queue=await tx.get<unknown[]>('ec:fu-queue')??[],fu=await tx.get<FollowSettings>('ec:fu-settings');
  await tx.put(KEY,next);
  // Old scheduled messages may refer to the previous business. Stop them
  // and require the operator to review the existing rules before enabling.
  if(queue.length)await tx.put('ec:fu-queue',[]);
  if(fu?.enabled)await tx.put('ec:fu-settings',{...fu,enabled:false,revision:fu.revision+1});
  return {settings:next,clearedFollowups:queue.length,followupDisabled:!!fu?.enabled};
 });
}
