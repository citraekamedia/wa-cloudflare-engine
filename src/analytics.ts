import {CRM_STAGES,crmMeta,crmSettings,type Customer} from './crm.ts';
import {customerIdOf,type CommerceEvent,type Order,type DB} from './commerce.ts';
const DAY=86400000, WIB=7*3600000;
const dayKey=(at:number)=>new Date(at+WIB).toISOString().slice(0,10);
const labels=['Prospek','Tertarik','Negosiasi','Closing','Pelanggan'];
async function* scan<T>(db:DB,prefix:string,start?:string){
 let cursor:string|undefined;
 for(;;){
  const rows=await db.list<T>({prefix,limit:100,...(cursor?{startAfter:cursor}:start?{start}: {})});
  for(const [key,value] of rows){cursor=key;yield value}
  if(rows.size<100)return;
 }
}
export async function analyticsResponse(req:Request,db:DB){
 const days=Number(new URL(req.url).searchParams.get('days')??7);
 if(![1,7,30].includes(days))return Response.json({error:'Periode tidak valid'},{status:400});
 const now=Date.now(),start=Math.floor((now+WIB)/DAY)*DAY-WIB-(days-1)*DAY;
 const series=Array.from({length:days},(_,i)=>({date:dayKey(start+i*DAY),incoming:0,bot:0,orders:0,revenue:0}));
 const byDate=new Map(series.map(row=>[row.date,row]));
 const bucket=(at:number)=>Number.isFinite(at)&&at>=start&&at<=now?byDate.get(dayKey(at)):undefined;
 let contacts=0,incoming=0,bot=0,orders=0,revenue=0;
 const stages=CRM_STAGES.map((stage,i)=>({stage,label:labels[i],count:0}));
 const active=new Set<string>(),buyers=new Set<string>();
 const products=new Map<string,{id:string;name:string;quantity:number}>();
 for await(const row of scan<Customer>(db,'ec:customer:')){
  if(row.crmHidden)continue;contacts++;const stage=stages.find(s=>s.stage===crmMeta(row).stage);if(stage)stage.count++;
 }
 for await(const event of scan<CommerceEvent>(db,'ec:event:', 'ec:event:'+String(start).padStart(13,'0'))){
  const b=bucket(event.at);if(!b||event.type!=='message.incoming')continue;
  incoming++;b.incoming++;active.add(customerIdOf(event.data));
 }
 for await(const row of scan<{at:number;actor:string;state:string}>(db,'ec:crm-out:')){
  const b=bucket(row.at);if(b&&row.actor==='bot'&&row.state==='submitted'){bot++;b.bot++}
 }
 for await(const row of scan<Order>(db,'ec:order:')){
  const b=bucket(row.createdAt);if(!b||row.status==='cancelled')continue;
  orders++;b.orders++;
  if(!['confirmed','processing','fulfilled'].includes(row.status))continue;
  revenue+=row.total;b.revenue+=row.total;buyers.add(row.customerId);
  for(const item of row.items){const p=products.get(item.productId)??{id:item.productId,name:item.name,quantity:0};p.quantity+=item.quantity;products.set(item.productId,p)}
 }
 const converted=[...buyers].filter(id=>active.has(id)).length;
 const saved=(await crmSettings(db)).saveOutgoing;
 return Response.json({contacts,incoming,bot,orders,revenue,conversion:active.size?Math.round(converted/active.size*1000)/10:null,days:series,stages,products:[...products.values()].sort((a,b)=>b.quantity-a.quantity).slice(0,10),note:'Periode WIB. Kontak dan pipeline adalah snapshot saat ini. Omzet berdasarkan tanggal pembuatan pesanan yang kini terverifikasi; bukan tanggal pembayaran. Konversi = kontak aktif yang memiliki pesanan terverifikasi / kontak aktif. Balasan chatbot hanya riwayat submitted yang tersimpan'+(saved?'.': '; penyimpanan riwayat keluar saat ini nonaktif.')},{headers:{'Cache-Control':'no-store'}});
}
