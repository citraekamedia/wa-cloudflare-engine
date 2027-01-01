import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dashboardResponse,dashboardJs,dashboardHtml,dashboardCss} from '../src/dashboard.ts';
import {qrSvg} from '../src/qr.ts';
test('dashboard routes served with CSP and no cache',async()=>{
 for(const path of ['/','/dashboard.css','/dashboard.js']){
  const response=dashboardResponse(path);assert.ok(response);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.match(response.headers.get('content-security-policy')??'',/frame-ancestors 'none'/);
 }
 assert.equal(dashboardResponse('/status'),undefined);assert.match(dashboardHtml,/type="password"/);
});
test('dashboard script parses and does not use persistent token storage or unsafe DOM sinks',()=>{
 assert.doesNotThrow(()=>new Function(dashboardJs));
 assert.doesNotMatch(dashboardJs.replace(/localStorage\.(?:getItem|removeItem)\('wa-catalog-default-kind'\)|localStorage\.setItem\('wa-catalog-default-kind',catalogManageModule\)/g,''),/(localStorage|sessionStorage|innerHTML|https?:\/\/)/);
 assert.match(dashboardJs,/localStorage\.setItem\('wa-catalog-default-kind',catalogManageModule\)/);
 assert.match(dashboardJs,/Authorization:'Bearer '\+requestToken/);
});
test('QR SVG contains only generated geometry with quiet zone, never raw payload',()=>{
 const svg=qrSvg('private-test-qr-payload');
 assert.match(svg,/viewBox="0 0 \d+ \d+"/);assert.match(svg,/<path d="M/);
 assert.doesNotMatch(svg,/private-test-qr-payload/);
 assert.doesNotMatch(svg,/<script|<image|href=/);
});

import {runInNewContext} from 'node:vm';
function harness(responses:Record<string,()=>Response>){
 const calls:string[]=[];
 const elements=new Map<string,any>();
 const element=(id:string)=>{if(!elements.has(id))elements.set(id,{addEventListener(){},textContent:'',className:''});return elements.get(id)};
 const context={document:{getElementById:element,addEventListener(){}},window:{addEventListener(){}},fetch:async(path:string)=>{calls.push(path);return responses[path]?.()??Response.json({error:'Not found'},{status:404})}};
 const read=runInNewContext(dashboardJs+'\n;readOverview',context) as ()=>Promise<any>;
 return {read,calls};
}
test('dashboard overview falls back on old backend and avoids repeated 404',async()=>{
 const {read,calls}=harness({'/health':()=>Response.json({ok:true,version:'0.3.1'}),'/status':()=>Response.json({status:'online'}),'/logs':()=>Response.json({events:[]}),'/delivery':()=>Response.json({messages:[]})});
 const snapshot=await read();assert.equal(snapshot.status.status,'online');assert.equal(snapshot.compatibility,true);
 await read();assert.equal(calls.filter(p=>p==='/api/v1/overview').length,1);
});
test('dashboard handles missing optional legacy panel without hiding online status',async()=>{
 const {read}=harness({'/health':()=>Response.json({ok:true,version:'0.3.1'}),'/status':()=>Response.json({status:'online'})});
 const snapshot=await read();assert.equal(snapshot.status.status,'online');assert.equal(snapshot.events,null);assert.equal(snapshot.messages,null);
});
test('dashboard does not mask other overview failures with compatibility fallback',async()=>{
 const {read,calls}=harness({'/health':()=>Response.json({ok:true,version:'0.3.1'}),'/api/v1/overview':()=>Response.json({error:'Unavailable'},{status:503})});
 await assert.rejects(read(),(e:any)=>e.status===503&&e.path==='/api/v1/overview');
 assert.equal(calls.includes('/status'),false);
});
test('combined overview is used when available',async()=>{
 const {read,calls}=harness({'/health':()=>Response.json({ok:true,version:'0.3.1'}),'/api/v1/overview':()=>Response.json({status:{status:'online'},events:[],messages:[]})});
 assert.equal((await read()).status.status,'online');assert.equal(calls.includes('/status'),false);
});

function photoHarness(responses:Record<string,(method:string)=>Response>){
 const calls:string[]=[];
 const el:any={addEventListener(){},textContent:'',className:''};
 class LocalFileReader{
  result='';onload?:()=>void;onerror?:()=>void;
  readAsDataURL(blob:Blob){blob.arrayBuffer().then(bytes=>{this.result='data:image/jpeg;base64,'+Buffer.from(bytes).toString('base64');this.onload?.()},()=>this.onerror?.())}
 }
 const context={document:{getElementById:()=>el,addEventListener(){}},window:{addEventListener(){}},FileReader:LocalFileReader,fetch:async(path:string,opt:{method?:string})=>{calls.push((opt?.method??'GET')+' '+path);return responses[path]?.(opt?.method??'GET')??Response.json({error:'Not found'},{status:404})}};
 const save=runInNewContext(dashboardJs+'\n;savePhoto',context) as (id:string,photo:{image:string;thumbnail:string})=>Promise<Blob>;
 return {calls,save};
}
test('photo upload success requires reading bytes back plus product metadata',async()=>{
 const bytes=Buffer.from([255,216,1,2,3,4,5,6,7,8,255,217]);
 const path='/api/v1/products/test/image';
 const {calls,save}=photoHarness({'/health':()=>Response.json({ok:true,version:'0.3.5'}),[path]:(method)=>method==='PUT'?Response.json({hasImage:true}):new Response(bytes,{headers:{'Content-Type':'image/jpeg'}}),'/api/v1/products/test':()=>Response.json({hasImage:true})});
 const blob=await save('test',{image:bytes.toString('base64'),thumbnail:'test'});assert.equal(blob.size,12);
 assert.ok(calls.includes('PUT '+path));assert.ok(calls.includes('GET '+path));assert.ok(calls.includes('GET /api/v1/products/test'));
});
test('photo upload does not report success when server readback differs or is missing',async()=>{
 const bytes=Buffer.from([255,216,1,2,3,4,5,6,7,8,255,217]),path='/api/v1/products/test/image';
 const h=photoHarness({'/health':()=>Response.json({ok:true,version:'0.3.5'}),[path]:(method)=>method==='PUT'?Response.json({hasImage:true}):new Response(bytes,{headers:{'Content-Type':'image/jpeg'}})});
 await assert.rejects(h.save('test',{image:'different',thumbnail:'test'}),/verifikasi ulang gagal/);
 const missing=photoHarness({'/health':()=>Response.json({ok:true,version:'0.3.5'}),[path]:(method)=>method==='PUT'?Response.json({hasImage:true}):Response.json({error:'Not found'},{status:404})});
 await assert.rejects(missing.save('test',{image:bytes.toString('base64'),thumbnail:'test'}),/HTTP 404/);
});

test('product manager edits existing product, archives/restores and removes photo through correct routes',async()=>{
 const nodes=new Map<string,any>(),requests:any[]=[];
 function makeNode(){return {querySelectorAll(selector:string):any[]{return this.children.flatMap((n:any)=>[...(String(n.className??'').split(' ').includes(selector.slice(1))?[n]:[]),...n.querySelectorAll(selector)])},querySelector(selector:string):any{return this.querySelectorAll(selector)[0]??null},closest(selector:string):any{return String((this as any).className??'').split(' ').includes(selector.slice(1))?this:(this as any).parentElement?.closest(selector)??null},value:'',textContent:'',hidden:false,children:[] as any[],listeners:{} as Record<string,Function>,files:[],dataset:{},append(...children:any[]){children=children.map(child=>typeof child==='string'?{textContent:child,children:[],querySelectorAll:()=>[]}:child);for(const child of children)child.parentElement=this;this.children.push(...children)},replaceChildren(...children:any[]){children=children.map(child=>typeof child==='string'?{textContent:child,children:[],querySelectorAll:()=>[]}:child);for(const child of children)child.parentElement=this;this.children=children},setAttribute(){},focus(){},reset(){},addEventListener(type:string,cb:Function){this.listeners[type]=cb}}}
 function get(id:string){if(!nodes.has(id))nodes.set(id,makeNode());return nodes.get(id)}
 let item={id:'test-product',name:'Kopi',category:'Minuman',description:'Kopi Aceh',price:12000,stock:5,active:true,hasImage:true};
 const path='/api/v1/products/test-product';
 const ctx={document:{getElementById:get,createElement:makeNode,addEventListener(){}},window:{addEventListener(){}},confirm:()=>true,fetch:async(url:string,opt:any)=>{
  const method=opt.method,body=opt.body?JSON.parse(opt.body):undefined;requests.push({url,method,body});
  if(url==='/status')return Response.json({backendVersion:'0.9.8'});
  if(url.startsWith('/api/v1/products?'))return Response.json({items:[item],nextCursor:null});
  if(url===path&&method==='GET')return Response.json(item);
  if(url===path&&method==='PUT'){item={...item,...body};return Response.json(item)}
  if(url===path&&method==='DELETE'){item.active=false;return Response.json({active:false})}
  if(url===path+'/image'&&method==='DELETE'){item.hasImage=false;return Response.json({hasImage:false})}
  return Response.json({error:'unexpected'},{status:404});
 }};
 const manager=runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();({loadProducts,productPayload})',ctx);
 const find=(text:string):any=>{const all=(n:any):any[]=>[n,...n.children.flatMap(all)];return all(get('catalog-feed')).find(n=>n.textContent===text)};
 get('catalog-status').value='all';
 await manager.loadProducts();
 await find('✎ Edit').listeners.click();
 assert.equal(get('product-name').value,'Kopi');assert.equal(get('product-description').value,'Kopi Aceh');assert.equal(get('product-save').textContent,'Simpan perubahan');
 get('product-name').value='Kopi Gayo';get('product-price').value='18000';
 await get('product-form').listeners.submit({preventDefault(){}});
 const edit=requests.find(r=>r.method==='PUT');assert.equal(edit.url,path);assert.deepEqual(edit.body,{name:'Kopi Gayo',price:18000,fulfillment:{delivery:true,pickup:false,cod:false}});assert.equal(item.hasImage,true);
 assert.equal(get('product-save').textContent,'Tambah produk');
 await find('✎ Edit').listeners.click();
 assert.equal(get('product-unlimited').checked,false);
 get('product-type').value='Software';get('product-license').value='Lifetime';get('product-platform').value='Windows';get('product-unlimited').checked=true;get('product-unlimited').listeners.change();
 assert.equal(get('product-stock').disabled,true);
 await get('product-form').listeners.submit({preventDefault(){}});
 assert.deepEqual(requests.filter(r=>r.method==='PUT').at(-1).body,{digitalType:'Software',license:'Lifetime',platform:'Windows',unlimitedStock:true});
 await find('✎ Edit').listeners.click();assert.equal(get('product-license').value,'Lifetime');assert.equal(get('product-unlimited').checked,true);get('product-name').value='Batal';get('product-cancel').listeners.click();assert.equal(get('product-save').textContent,'Tambah produk');
 await find('Hapus').listeners.click();assert.equal(item.active,true);assert.ok(!requests.some(r=>r.method==='DELETE'&&r.url===path+'/permanent'));
 await find('Arsipkan').listeners.click();assert.equal(item.active,false);assert.ok(find('Aktifkan kembali'));
 await find('Aktifkan kembali').listeners.click();assert.equal(item.active,true);
 await find('Hapus Foto').listeners.click();assert.equal(item.hasImage,false);
 assert.ok(requests.some(r=>r.method==='DELETE'&&r.url===path));
 assert.ok(requests.some(r=>r.method==='DELETE'&&r.url===path+'/image'));
 assert.ok(!requests.some(r=>r.method==='POST'));
});

test('FAQ dashboard shows verified save, survives unrelated busy actions and keeps draft on failure',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];
 function node(){return {value:'',textContent:'',className:'',disabled:false,children:[] as any[],listeners:{} as Record<string,Function>,append(...children:any[]){this.children.push(...children)},replaceChildren(...children:any[]){this.children=children},setAttribute(){},addEventListener(type:string,cb:Function){this.listeners[type]=cb}}}
 function get(id:string){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)}
 let stored:any[]=[];let failWrite=false,failVerify=false;
 const ctx={TextEncoder,document:{getElementById:get,createElement:node,addEventListener(){}},window:{addEventListener(){}},confirm:()=>true,fetch:async(path:string,opt:any)=>{
  const method=opt?.method??'GET';calls.push(method+' '+path);
  if(path==='/health')return Response.json({ok:true,version:'0.4.2'});
  if(path!=='/api/v1/knowledge')return Response.json({error:'Not found'},{status:404});
  if(method==='PUT'){if(failWrite)return Response.json({error:'Storage operation failed'},{status:500});stored=JSON.parse(opt.body).items;return Response.json({items:stored})}
  if(failVerify)return Response.json({error:'Unavailable'},{status:503});
  return Response.json({items:stored});
 }};
 runInNewContext(dashboardJs+'\n;active=true;busy=true;',ctx);
 await get('faq-load').listeners.click();assert.equal(get('faq-save').disabled,false);
 get('faq-add').listeners.click();const row=get('faq-rows').children[0];row.children[0].value='jasa wa blast';row.children[1].value='maaf jasa wa blast sementara closed.';
 await get('faq-save').listeners.click();
 assert.match(get('faq-result').textContent,/1 FAQ berhasil disimpan dan terverifikasi/);assert.deepEqual(stored,[{question:'jasa wa blast',answer:'maaf jasa wa blast sementara closed.'}]);
 assert.deepEqual(calls.filter(c=>c.endsWith('/api/v1/knowledge')),['GET /api/v1/knowledge','PUT /api/v1/knowledge','GET /api/v1/knowledge']);
 row.children[1].value='Jawaban yang diubah';row.children[1].listeners.input();
 failWrite=true;await get('faq-save').listeners.click();
 assert.match(get('faq-result').textContent,/HTTP 500/);assert.equal(row.children[1].value,'Jawaban yang diubah');assert.equal(get('faq-save').disabled,false);
 failWrite=false;failVerify=true;await get('faq-save').listeners.click();
 assert.match(get('faq-result').textContent,/verifikasi belum berhasil/);assert.equal(row.children[1].value,'Jawaban yang diubah');
 failVerify=false;await get('faq-save').listeners.click();assert.match(get('faq-result').textContent,/terverifikasi/);
 row.children[0].value='';const count=calls.length;await get('faq-save').listeners.click();assert.equal(calls.length,count);assert.match(get('faq-result').textContent,/Lengkapi pertanyaan/);
});

test('chatbot catalog response fields load and save with readback feedback',async()=>{
 const nodes=new Map<string,any>(),requests:string[]=[];
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{value:'',checked:false,disabled:false,textContent:'',listeners:{} as Record<string,Function>,addEventListener(type:string,cb:Function){this.listeners[type]=cb}});return nodes.get(id)};
 let stored:any={enabled:true,welcome:'Halo',aiEnabled:false,catalogMissReply:'Lama',catalogEmptyReply:'Kosong'};
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},confirm:()=>true,fetch:async(path:string,opt:any)=>{
  const method=opt?.method??'GET';requests.push(method+' '+path);
  if(path==='/health')return Response.json({ok:true,version:'0.4.5'});
  if(path==='/status')return Response.json({backendVersion:'0.9.8'});
  if(path==='/api/v1/chatbot'){if(method==='PUT')stored={...stored,...JSON.parse(opt.body)};return Response.json(stored)}
  return Response.json({error:'Not found'},{status:404});
 }};
 runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();',ctx);
 await get('bot-load').listeners.click();assert.equal(get('bot-catalog-miss').value,'Lama');assert.equal(get('bot-catalog-empty').value,'Kosong');
 get('bot-catalog-miss').value='Maaf Kak, produk tidak ditemukan.';get('bot-catalog-empty').value='Hubungi ADMIN.';get('ai-system-prompt').value='Gali kebutuhan';get('ai-sales-instructions').value='Sarankan produk yang cocok';get('ai-closing-instructions').value='Tawarkan demo';get('ai-handoff-reply').value='Admin akan membantu';
 await get('bot-form').listeners.submit({preventDefault(){}});
 assert.equal(stored.catalogMissReply,'Maaf Kak, produk tidak ditemukan.');assert.equal(stored.catalogEmptyReply,'Hubungi ADMIN.');assert.equal(stored.aiSystemPrompt,'Gali kebutuhan');assert.equal(stored.aiSalesInstructions,'Sarankan produk yang cocok');assert.equal(stored.aiClosingInstructions,'Tawarkan demo');assert.equal(stored.handoffReply,'Admin akan membantu');assert.match(get('bot-result').textContent,/terverifikasi/);
 assert.deepEqual(requests.filter(x=>x.endsWith('/api/v1/chatbot')),['GET /api/v1/chatbot','PUT /api/v1/chatbot','GET /api/v1/chatbot']);
});

test('reset session requires an explicit dashboard confirmation and the matching disconnected backend',async()=>{
 const nodes=new Map<string,any>(),requests:any[]=[];
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',hidden:false,disabled:false,removeAttribute(){},listeners:{} as Record<string,Function>,addEventListener(type:string,cb:Function){this.listeners[type]=cb}});return nodes.get(id)};
 let approved=false,enabled=false,version='0.9.8';
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},confirm:()=>approved,fetch:async(path:string,opt:any)=>{requests.push({path,method:opt?.method??'GET',body:opt?.body?JSON.parse(opt.body):undefined});
 if(path==='/health')return Response.json({ok:true,version});
 if(path==='/status')return Response.json({backendVersion:version,enabled});
 if(path==='/session/reset')return Response.json({ok:true,resetPending:false});
 return Response.json({error:'Not found'},{status:404});
 }};
 runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();',ctx);
 await get('reset-session').listeners.click();assert.equal(requests.filter(r=>r.path==='/session/reset').length,0);
 approved=true;enabled=true;await assert.rejects(get('reset-session').listeners.click(),/Disconnect/);
 enabled=false;version='0.6.0';await assert.rejects(get('reset-session').listeners.click(),/backend 0.9.8/);
 version='0.9.8';await get('reset-session').listeners.click();
 assert.deepEqual(requests.filter(r=>r.path==='/session/reset'),[{path:'/session/reset',method:'POST',body:{confirm:'RESET_SESSION'}}]);
 assert.match(get('notice').textContent,/Klik Connect/);
 assert.ok(!requests.some(r=>r.path==='/start')); // never auto connect
});

test('sidebar pages and AI subtabs preserve existing forms, IDs, and draft state',async()=>{
 const ids=[...dashboardHtml.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(new Set(ids).size,ids.length);
 const pages=['dashboard','whatsapp','inbox','catalog','ai','faq','handoff','diagnostics','payment','orders','crm','followup'];
 for(const id of pages){assert.ok(ids.includes('nav-'+id));assert.ok(ids.includes('page-'+id))}
 for(const id of ['product-form','bot-form','send-form','faq-save','probe','card-probe','reset-session','logs','delivery'])assert.ok(ids.includes(id));
 const nodes=new Map<string,any>(),calls:string[]=[];
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',hidden:false,checked:false,disabled:false,attrs:{} as Record<string,string>,listeners:{} as Record<string,Function>,setAttribute(k:string,v:string){this.attrs[k]=v},removeAttribute(k:string){delete this.attrs[k]},addEventListener(type:string,cb:Function){this.listeners[type]=cb}});return nodes.get(id)};
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){},scrollTo(){}},fetch:async(path:string)=>{calls.push(path);return path==='/health'?Response.json({ok:true,version:'0.9.8'}):path==='/api/v1/chatbot'?Response.json({enabled:true,welcome:'Halo',aiSystemPrompt:'Saved prompt'}):Response.json({error:'Not found'},{status:404})}};
 const ui=runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();({showPage,selectAiTab})',ctx);
 ui.showPage('dashboard',false);
 assert.deepEqual(pages.filter(p=>!get('page-'+p).hidden),['dashboard']);
 get('menu-toggle').listeners.click();assert.equal(get('sidebar').attrs['data-open'],'true');
 get('nav-ai').listeners.click();await new Promise(r=>setImmediate(r));
 assert.deepEqual(pages.filter(p=>!get('page-'+p).hidden),['ai']);assert.equal(get('page-title').textContent,'AI Sales Assistant');assert.equal(get('nav-ai').attrs['aria-current'],'page');assert.equal(get('sidebar').attrs['data-open'],'false');
 assert.equal(get('ai-system-prompt').value,'Saved prompt');get('ai-tab-prompt').listeners.click();assert.equal(get('ai-panel-prompt').hidden,false);assert.equal(get('ai-panel-identity').hidden,true);assert.equal(get('ai-tab-prompt').attrs['aria-pressed'],'true');
 get('ai-system-prompt').value='Unsaved draft';
 ui.showPage('dashboard');ui.showPage('ai');await new Promise(r=>setImmediate(r));
 assert.equal(get('ai-system-prompt').value,'Unsaved draft');assert.equal(calls.filter(p=>p==='/api/v1/chatbot').length,1);
 ui.showPage('no-such-page');assert.equal(get('page-title').textContent,'AI Sales Assistant');
});

test('payment dashboard loads and saves exact bank/wallet settings with server readback',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',hidden:false,disabled:false,addEventListener(type:string,cb:Function){this[type]=cb}});return nodes.get(id)};
 let settings={methods:[{kind:'bank',provider:'BANK UJI',number:'000001',holder:'Uji'}],instructions:'Catatan'};
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},confirm:()=>true,fetch:async(path:string,opt:any)=>{
  calls.push(opt.method+' '+path);
  if(path==='/status')return Response.json({backendVersion:'0.9.8'});
  if(path==='/api/v1/payment'){if(opt.method==='PUT')settings=JSON.parse(opt.body);return Response.json(settings)}
  return Response.json({error:'Not found'},{status:404});
 }};
 const ui=runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();({loadPayment})',ctx);
 await ui.loadPayment();assert.equal(get('payment-number-0').value,'000001');assert.equal(get('payment-save').disabled,false);
 get('payment-kind-1').value='wallet';get('payment-provider-1').value='Wallet Uji';get('payment-number-1').value='000002';get('payment-holder-1').value='Uji';
 await get('payment-form').submit({preventDefault(){}});
 // Listener starts an async action; allow the readback chain to complete.
 await new Promise(r=>setImmediate(r));
 assert.equal(settings.methods.length,2);assert.equal(settings.methods[1].number,'000002');assert.ok(calls.includes('PUT /api/v1/payment'));assert.equal(get('payment-result').textContent,'Metode pembayaran tersimpan.');
});

test('adaptive polling keeps QR fast, reduces stable polling, and backs off on errors',()=>{
 const node={addEventListener(){},textContent:''};
 const ctx={document:{getElementById:()=>node,addEventListener(){}},window:{addEventListener(){}},fetch:async()=>Response.json({ok:true,version:'0.9.8'})};
 const delay=runInNewContext(dashboardJs+'\n;pollDelay',ctx);
 for(const s of ['qr','connecting','recovering','retrying',''])assert.equal(delay(s),10000);
 assert.equal(delay('online'),30000);assert.equal(delay('offline'),60000);assert.equal(delay('blocked'),60000);
 assert.equal(delay('online',1),30000);assert.equal(delay('online',2),60000);assert.equal(delay('online',4),120000);
 assert.match(dashboardHtml,/Counter penghematan ini hanya sejak instance backend dimulai/);
});

test('Smart CRM dashboard loads, searches, saves profiles/settings and requests history on demand',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];
 function makeNode(){return {value:'',checked:false,textContent:'',hidden:false,children:[] as any[],listeners:{} as Record<string,Function>,append(...items:any[]){this.children.push(...items)},replaceChildren(...items:any[]){this.children=items},setAttribute(){},removeAttribute(){},reset(){},addEventListener(type:string,cb:Function){this.listeners[type]=cb}}}
 function get(id:string){if(!nodes.has(id))nodes.set(id,makeNode());return nodes.get(id)}
 const id='pn-6281234567890';let profile={id,name:'Budi',phone:'6281234567890',crm:{stage:'prospect',tags:[] as string[],notes:'',stageLocked:false},updatedAt:1234,firstSeenAt:1234};
 let settings={askName:false,autoStage:true,saveOutgoing:false,namePrompt:'Boleh tahu nama?'};
 const ctx={document:{getElementById:get,createElement:makeNode,addEventListener(){}},window:{addEventListener(){}},fetch:async(path:string,opt:any)=>{
  calls.push(opt.method+' '+path);
  if(path==='/health')return Response.json({version:'0.9.8',ok:true});if(path==='/status')return Response.json({backendVersion:'0.9.8'});
  if(path==='/api/v1/crm/settings'){if(opt.method==='PUT')settings=JSON.parse(opt.body);return Response.json(settings)}
  if(path==='/api/v1/crm/customers/'+id){if(opt.method==='PUT'){const p=JSON.parse(opt.body);profile={...profile,name:p.name,crm:{stage:p.stage,tags:p.tags,notes:p.notes,stageLocked:p.stageLocked}}}return Response.json(profile)}
  if(path.startsWith('/api/v1/crm/customers?'))return Response.json({items:[profile],nextCursor:null});
  if(path.startsWith('/api/v1/crm/history/'))return Response.json({items:[{id:'m',at:1234,text:'<b>unsafe</b>',direction:'in'}],nextCursor:null});
  if(path.startsWith('/api/v1/crm/orders/'))return Response.json({items:[],nextCursor:null});
  return Response.json({error:'Not found'},{status:404});
 }};
 const ui=runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();notice=()=>{};({loadCrm,crmOpen,resetCrm})',ctx);
 await ui.loadCrm();assert.equal(get('crm-num-prospect').textContent,'1');assert.equal(get('crm-ask-name').checked,false);assert.equal(get('crm-settings-save').disabled,false);
 await ui.crmOpen(id);assert.equal(get('crm-detail').hidden,false);assert.equal(get('crm-name').value,'Budi');assert.equal(calls.some(x=>x.includes('/history/')),false);
 get('crm-name').value='Budi Baru';get('crm-stage').value='negotiation';get('crm-tags').value='VIP, Lead IG';get('crm-notes').value='Catatan';get('crm-lock').checked=true;
 await get('crm-profile-form').listeners.submit({preventDefault(){}});assert.equal(profile.name,'Budi Baru');assert.equal(profile.crm.stage,'negotiation');assert.deepEqual(profile.crm.tags,['VIP','Lead IG']);assert.equal(profile.crm.stageLocked,true);assert.match(get('crm-profile-result').textContent,/terverifikasi/);
 get('crm-ask-name').checked=true;await get('crm-settings-form').listeners.submit({preventDefault(){}});assert.equal(settings.askName,true);assert.match(get('crm-settings-result').textContent,/terverifikasi/);
 get('crm-search').value='Budi & VIP';await get('crm-search-form').listeners.submit({preventDefault(){}});assert.ok(calls.some(x=>x.includes('q=Budi%20%26%20VIP')));
 await get('crm-history-load').listeners.click();assert.equal(get('crm-history-feed').children[0].children[1].textContent,'<b>unsafe</b>');
 await get('crm-orders-load').listeners.click();assert.match(get('crm-orders-feed').children[0].textContent,/Belum ada/);
 ui.resetCrm();assert.equal(get('crm-detail').hidden,true);assert.equal(get('crm-history-feed').children.length,0);
});

test('follow-up dashboard loads rules, saves/readbacks, schedules one consenting contact, and cancels manually',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];
 function makeNode(){return {value:'',checked:false,textContent:'',disabled:false,hidden:false,children:[] as any[],listeners:{} as Record<string,Function>,append(...items:any[]){this.children.push(...items)},replaceChildren(...items:any[]){this.children=items},setAttribute(){},removeAttribute(){},reset(){},addEventListener(t:string,cb:Function){this.listeners[t]=cb}}}
 function get(id:string){if(!nodes.has(id))nodes.set(id,makeNode());return nodes.get(id)}
 const id='pn-6281234567890',settingsBase='/api/v1/followup/settings',now=Date.now();let settings={enabled:false,dailyLimit:10,startHour:8,endHour:20,revision:0,rules:Object.fromEntries(['prospect','interested','negotiation','invoice','after_sale'].map(k=>[k,{enabled:true,delayMinutes:1440,template:'Halo {nama}'}]))};
 let consent:any=null,pending:any=null,history:any[]=[];
 const contact=()=>({id,name:'Budi',phone:id.slice(3),eligibleRecipient:true,consent,consentActive:consent?.status==='granted',consentExpiresAt:now+86400000,rule:'interested',reason:!consent?'consent_required':null,reasonMessage:!consent?'Persetujuan diperlukan':null,pending,lastAttemptAt:null});
 const ctx={document:{getElementById:get,createElement:makeNode,addEventListener(){}},window:{addEventListener(){},scrollTo(){}},confirm:()=>true,fetch:async(path:string,opt:any)=>{
  calls.push(opt.method+' '+path);
  if(path==='/health')return Response.json({version:'0.9.8',ok:true});if(path==='/status')return Response.json({backendVersion:'0.9.8'});
  if(path===settingsBase){if(opt.method==='PUT'){settings={...JSON.parse(opt.body),revision:settings.revision+1};return Response.json({settings,cleared:0})}return Response.json(settings)}
  if(path==='/api/v1/followup/queue')return Response.json({items:pending?[pending]:[],queued:pending?1:0,capacity:100,dailyAttempted:0,dailyLimit:settings.dailyLimit,enabled:settings.enabled,insideWindow:true});
  if(path.startsWith('/api/v1/followup/history'))return Response.json({items:history,nextCursor:null});
  if(path.startsWith('/api/v1/crm/customers?'))return Response.json({items:[{id,name:'Budi',phone:id.slice(3)}],nextCursor:null});
  if(path==='/api/v1/followup/contacts/'+id){if(opt.method==='PUT'){const body=JSON.parse(opt.body);assert.equal(body.confirm,true);assert.ok(body.note);consent={status:body.status,source:'admin',at:now}}return Response.json(contact())}
  if(path==='/api/v1/followup/schedule/'+id){pending={id:'test-job',customerId:id,rule:'interested',dueAt:now+3600000,expiresAt:now+86400000};return Response.json(pending,{status:201})}
  if(path==='/api/v1/followup/cancel/'+id){history=[{...pending,state:'cancelled',at:now,reason:'manual'}];pending=null;return Response.json({cancelled:true})}
  return Response.json({error:'Not found'},{status:404});
 }};
 const ui=runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();notice=()=>{};({loadFollowupPage,fuOpen,resetFollowup})',ctx);
 await ui.loadFollowupPage();assert.equal(get('fu-status').textContent,'Nonaktif');assert.equal(get('fu-settings-save').disabled,false);assert.equal(get('fu-delay-invoice').value,'1440');
 get('fu-enabled').checked=true;get('fu-limit').value='5';get('fu-template-interested').value='Halo {nama}, apakah perlu bantuan?';
 await get('fu-settings-form').listeners.submit({preventDefault(){}});assert.equal(settings.enabled,true);assert.equal(settings.dailyLimit,5);assert.match(get('fu-settings-result').textContent,/terverifikasi/);
 get('fu-search').value='Budi & VIP';await get('fu-search-form').listeners.submit({preventDefault(){}});assert.ok(calls.some(c=>c.includes('q=Budi%20%26%20VIP')));
 await ui.fuOpen(id);assert.equal(get('fu-schedule').disabled,true);get('fu-note').value='Izin eksplisit';get('fu-confirm').checked=true;
 await get('fu-consent-form').listeners.submit({preventDefault(){}});assert.equal(consent.status,'granted');assert.equal(get('fu-schedule').disabled,false);
 await get('fu-schedule').listeners.click();assert.equal(get('fu-queued').textContent,'1 / 100');assert.match(get('fu-contact-result').textContent,/Dijadwalkan/);assert.equal(get('fu-schedule').disabled,true);
 await get('fu-cancel').listeners.click();assert.equal(get('fu-queued').textContent,'0 / 100');assert.equal(pending,null);
 await get('fu-history-load').listeners.click();assert.match(get('fu-history').children[0].children[0].textContent,/Dibatalkan/);
 ui.resetFollowup();assert.equal(get('fu-contact').hidden,true);assert.equal(get('fu-settings-save').disabled,true);
});

test('business module dashboard loads and activates separate catalog, sets module-specific editor and inquiry controls',async()=>{
 const nodes=new Map<string,any>(),requests:any[]=[];
 function node(){return {querySelectorAll(selector:string){return this.children.filter((n:any)=>String(n.className??'').split(' ').includes(selector.slice(1)))},value:'',checked:false,disabled:false,textContent:'',hidden:false,dataset:{},children:[] as any[],listeners:{} as Record<string,Function>,append(...v:any[]){this.children.push(...v)},replaceChildren(...v:any[]){this.children=v},setAttribute(){},removeAttribute(){},reset(){},focus(){},addEventListener(t:string,cb:Function){this.listeners[t]=cb}}}
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 let state={activeModule:'digital',revision:0},status='new',allow=false;
 const ctx={document:{getElementById:get,createElement:node,addEventListener(){}},window:{addEventListener(){}},confirm:()=>allow,fetch:async(path:string,opt:any)=>{
  const method=opt.method||'GET',body=opt.body?JSON.parse(opt.body):undefined;requests.push({method,path,body});
  if(path==='/api/v1/business-module'){if(method==='PUT'){state={activeModule:body.activeModule,revision:state.revision+1};return Response.json({settings:state,clearedFollowups:2,followupDisabled:true})}return Response.json(state)}
  if(path.startsWith('/api/v1/products?'))return Response.json({items:[],nextCursor:null});
  if(path.startsWith('/api/v1/inquiries?'))return Response.json({items:[{id:'property-test',productName:'Rumah Test',customerId:'pn-test',status,createdAt:1}],nextCursor:null});
  if(path==='/api/v1/inquiries/property-test'&&method==='PUT'){status=body.status;return Response.json({status})}
  return Response.json({error:'Not found'},{status:404});
 }};
 const ui=runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();({loadModulePage,productPayload,beginProductEdit})',ctx);
 await ui.loadModulePage();assert.match(get('module-badge').textContent,/Produk Digital/);assert.equal(get('module-inquiry-panel').hidden,true);
 get('module-active').value='property';await get('module-activate').listeners.click();assert.equal(state.activeModule,'digital');
 allow=true;await get('module-activate').listeners.click();assert.equal(state.activeModule,'property');assert.match(get('module-badge').textContent,/Properti/);assert.equal(get('module-inquiry-panel').hidden,false);
 assert.equal(get('product-stock').disabled,true);assert.equal(get('product-price').disabled,true);assert.equal(get('product-fields-property').hidden,false);assert.equal(get('product-digital-fields').hidden,true);
 get('product-name').value='Rumah';get('product-field-property-location').value='Aceh';const payload=ui.productPayload();assert.equal(payload.module,'property');assert.equal(payload.priceMode,'ask');assert.equal(payload.price,0);assert.equal(payload.details.location,'Aceh');
 const inquiry=get('module-inquiry-feed').children[0];assert.equal(inquiry.children[0].textContent,'Rumah Test');await inquiry.children[2].children[0].listeners.click();assert.equal(status,'contacted');
 assert.ok(requests.some(r=>r.path==='/api/v1/products?limit=50&module=property'));
 ui.beginProductEdit({id:'home',module:'property',name:'Rumah',priceMode:'from',price:2500000000,stock:0,details:{location:'Aceh'}});assert.equal(get('product-price').disabled,false);assert.equal(get('product-price').max,'1000000000000');assert.equal(get('product-field-property-location').value,'Aceh');
 get('module-manage').value='retail';get('module-manage').listeners.change();await new Promise(r=>setImmediate(r));assert.equal(state.activeModule,'property');assert.equal(get('product-stock').disabled,false);assert.equal(get('product-unlimited-label').hidden,true);assert.equal(get('module-inquiry-panel').hidden,true);
});

test('active admin card replaces QR and clears identity when disconnected',()=>{
 const elements=new Map<string,any>();const element=(id:string)=>{if(!elements.has(id))elements.set(id,{addEventListener(){},removeAttribute(){},hidden:false,textContent:'',className:''});return elements.get(id)};
 const render=runInNewContext(dashboardJs+'\n;renderAdmin',{document:{getElementById:element,addEventListener(){}},window:{addEventListener(){}}});
 assert.equal(render({status:'online',admin:{name:'Admin',phone:'6281234567890'}}),true);
 assert.equal(element('admin-account').hidden,false);assert.equal(element('qr-placeholder').hidden,true);assert.equal(element('qr-img').hidden,true);
 assert.equal(element('admin-phone').textContent,'+6281234567890');assert.equal(element('admin-name').textContent,'Admin');
 render({status:'offline',admin:{name:'Admin',phone:'6281234567890'}});
 assert.equal(element('admin-account').hidden,true);assert.equal(element('admin-phone').textContent,'Nomor belum tersedia');assert.equal(element('admin-name').textContent,'Akun WhatsApp aktif');
 render({status:'online'});assert.equal(element('admin-account').hidden,false);assert.equal(element('admin-phone').textContent,'Nomor belum tersedia');
 assert.match(dashboardHtml,/id="admin-account"/);
});

test('inbox groups contacts, resolves verified aliases, deduplicates and orders messages',()=>{
 const elements=new Map<string,any>();
 const get=(id:string)=>{if(!elements.has(id))elements.set(id,{addEventListener(){},textContent:'',value:'',className:''});return elements.get(id)};
 const api=runInNewContext(dashboardJs+'\n;({groupInbox,inboxText,inboxMatches})',{document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}}});
 const rows=[
  {id:'1',jid:'628111111111@s.whatsapp.net',phone:'628111111111',lid:'123456@lid',text:'Halo',receivedAt:100},
  {id:'2',jid:'123456:2@lid',text:'Produk',receivedAt:200},
  {id:'2',jid:'628111111111@s.whatsapp.net',phone:'628111111111',text:'Produk',receivedAt:200},
  {id:'3',jid:'628222222222@s.whatsapp.net',text:'Beli',receivedAt:300},
  {id:'4',jid:'777888@lid',text:'waec:buy:secret:1',receivedAt:400},
 ];
 const groups=api.groupInbox(rows);
 assert.equal(groups.length,3);assert.equal(groups[0].key,'lid-777888');assert.equal(groups[1].title,'+628222222222');
 assert.equal(groups[2].key,'pn-628111111111');assert.equal(groups[2].messages.length,2);assert.equal(groups[2].messages[0].text,'Halo');assert.equal(groups[2].last.text,'Produk');
 assert.equal(api.inboxText(groups[0].last),'Permintaan pembelian produk');assert.equal(api.inboxMatches(groups[2],'halo'),true);assert.equal(api.inboxMatches(groups[2],'beli'),false);
});
test('inbox layout shows a single action and chronological messages for selected contact',()=>{
 const nodes=new Map<string,any>();
 const make=(tag:string)=>({tag,value:'',children:[] as any[],textContent:'',hidden:false,className:'',handlers:{} as Record<string,()=>void>,addEventListener(k:string,fn:()=>void){this.handlers[k]=fn},setAttribute(){},append(...a:any[]){this.children.push(...a)},replaceChildren(){this.children=[]}});
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,make(id));return nodes.get(id)};
 const api=runInNewContext(dashboardJs+'\n;({renderInbox,groupInbox,setRows:rows=>{inboxGroups=groupInbox(rows)},resetInbox})',{document:{getElementById:get,createElement:make,addEventListener(){}},window:{addEventListener(){}}});
 api.setRows([{id:'1',phone:'628111111111',text:'Pertama',receivedAt:100},{id:'2',phone:'628111111111',text:'Kedua',receivedAt:200},{id:'3',phone:'628222222222',text:'Lain',receivedAt:50}]);
 api.renderInbox();assert.equal(get('inbox-list').children.length,2);assert.equal(get('inbox-contact-name').textContent,'+628111111111');assert.equal(get('inbox-takeover').hidden,false);
 const bubbles=get('inbox').children.filter((n:any)=>n.className==='inbox-bubble');assert.equal(bubbles.length,2);assert.equal(bubbles[0].children[0].textContent,'Pertama');assert.equal(bubbles[1].children[0].textContent,'Kedua');
 get('inbox-list').children[1].handlers.click();assert.equal(get('inbox-contact-name').textContent,'+628222222222');
 get('inbox-search').value='kedua';api.renderInbox();assert.equal(get('inbox-list').children.length,1);assert.equal(get('inbox-contact-name').textContent,'+628111111111');
 api.resetInbox();assert.equal(get('inbox-chat-head').hidden,true);assert.equal(get('inbox-search').value,'');
 assert.match(dashboardHtml,/id="inbox-list"/);assert.match(dashboardHtml,/id="inbox-takeover"/);
});

test('contact reset and removal require confirmation and update CRM view',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];let allow=false,removed=false;
 function node(){return {value:'',checked:false,textContent:'',hidden:false,children:[] as any[],listeners:{} as Record<string,Function>,append(...items:any[]){this.children.push(...items)},replaceChildren(...items:any[]){this.children=items},setAttribute(){},reset(){},addEventListener(type:string,cb:Function){this.listeners[type]=cb}}}
 function get(id:string){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)}
 const id='pn-6281234567890';let profile={id,name:'Budi',phone:'6281234567890',crm:{stage:'customer',tags:['VIP'],notes:'catatan',stageLocked:true},updatedAt:1234};
 const ctx={document:{getElementById:get,createElement:node,addEventListener(){}},window:{addEventListener(){}},confirm:()=>allow,fetch:async(path:string,opt:any)=>{
  calls.push(opt.method+' '+path);
  if(path==='/health')return Response.json({version:'0.9.8',ok:true});if(path==='/status')return Response.json({backendVersion:'0.9.8'});
  if(path==='/api/v1/crm/reset-contact/'+id){assert.equal(JSON.parse(opt.body).confirm,'RESET_CRM_CONTACT');profile={...profile,name:'',crm:{stage:'prospect',tags:[],notes:'',stageLocked:false}};return Response.json(profile)}
  if(path==='/api/v1/crm/customers/'+id){if(opt.method==='DELETE'){assert.equal(JSON.parse(opt.body).confirm,'DELETE_CRM_CONTACT');removed=true;return Response.json({ok:true,id,removedFromCrm:true})}return Response.json(profile)}
  if(path.startsWith('/api/v1/crm/customers?'))return Response.json({items:removed?[]:[profile],nextCursor:null});
  return Response.json({error:'Not found'},{status:404});
 }};
 const ui=runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();notice=()=>{};({crmOpen,loadCrmRows})',ctx);
 await ui.crmOpen(id);await get('crm-reset-contact').listeners.click();assert.equal(calls.some(p=>p.includes('reset-contact')),false);
 allow=true;await get('crm-reset-contact').listeners.click();assert.equal(get('crm-name').value,'');assert.equal(get('crm-stage').value,'prospect');assert.equal(get('crm-num-prospect').textContent,'1');
 allow=false;await get('crm-delete-contact').listeners.click();assert.equal(removed,false);
 allow=true;await get('crm-delete-contact').listeners.click();assert.equal(removed,true);assert.equal(get('crm-detail').hidden,true);assert.equal(get('crm-num-prospect').textContent,'0');
 assert.match(dashboardHtml,/id="crm-reset-contact"/);assert.match(dashboardHtml,/id="crm-delete-contact"/);
});

test('CRM workspace has compact directory, tabs and collapsible add/contact settings',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];
 function node(tag=''){return {tag,value:'',checked:false,textContent:'',hidden:false,children:[] as any[],listeners:{} as Record<string,Function>,attrs:{} as Record<string,string>,append(...items:any[]){this.children.push(...items)},replaceChildren(...items:any[]){this.children=items},setAttribute(k:string,v:string){this.attrs[k]=v},reset(){},addEventListener(type:string,cb:Function){this.listeners[type]=cb}}}
 function get(id:string){if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id)}
 const id='pn-6281234567890',profile={id,name:'Budi Santoso',phone:'6281234567890',crm:{stage:'customer',tags:['VIP'],notes:'catatan',stageLocked:false},updatedAt:1234};
 const ctx={document:{getElementById:get,createElement:node,addEventListener(){}},window:{addEventListener(){}},fetch:async(path:string,opt:any)=>{
  calls.push(opt.method+' '+path);if(path==='/health')return Response.json({ok:true,version:'0.9.8'});
  if(path==='/api/v1/crm/customers/'+id)return Response.json(profile);
  if(path.startsWith('/api/v1/crm/customers?'))return Response.json({items:[profile],nextCursor:null});
  return Response.json({error:'Not found'},{status:404});
 }};
 const ui=runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();({crmOpen,loadCrmRows,resetCrm})',ctx);
 ui.resetCrm();assert.equal(get('crm-add-box').hidden,true);get('crm-add-toggle').listeners.click();assert.equal(get('crm-add-box').hidden,false);get('crm-add-cancel').listeners.click();assert.equal(get('crm-add-box').hidden,true);
 await ui.loadCrmRows();const row=get('crm-feed').children[0];assert.equal(row.tag,'tr');assert.equal(row.children.length,5);
 await ui.crmOpen(id);assert.equal(get('crm-profile-avatar').textContent,'BS');assert.equal(get('crm-pane-profile').hidden,false);assert.equal(get('crm-feed').children[0].attrs['data-selected'],'true');
 get('crm-tab-history').listeners.click();assert.equal(get('crm-pane-profile').hidden,true);assert.equal(get('crm-pane-history').hidden,false);assert.equal(calls.some(c=>c.includes('/history/')),false);
 get('crm-tab-orders').listeners.click();assert.equal(get('crm-pane-history').hidden,true);assert.equal(get('crm-pane-orders').hidden,false);
 get('crm-close').listeners.click();assert.equal(get('crm-detail').hidden,true);assert.equal(get('crm-feed').children[0].attrs['data-selected'],'false');
 assert.match(dashboardHtml,/<table class="crm-table">/);assert.match(dashboardHtml,/<details class="panel crm-settings"/);assert.match(dashboardHtml,/id="crm-danger-zone"/);
});

test('manual follow-up composer sends now or schedules exact WIB date with confirmation',async()=>{
 const nodes=new Map<string,any>(),requests:any[]=[];let allow=true;
 function makeNode(){return {value:'',checked:false,textContent:'',disabled:false,hidden:false,children:[] as any[],listeners:{} as Record<string,Function>,append(...items:any[]){this.children.push(...items)},replaceChildren(...items:any[]){this.children=items},setAttribute(){},reset(){},addEventListener(t:string,cb:Function){this.listeners[t]=cb}}}
 function get(id:string){if(!nodes.has(id))nodes.set(id,makeNode());return nodes.get(id)}
 const id='pn-6281234567890',now=Date.now();
 const profile={id,name:'Budi',phone:'6281234567890',consentActive:true,consent:{source:'admin',status:'granted'},eligibleRecipient:true,consentExpiresAt:now+86400000,manualReason:null,pending:null,reason:'disabled'};
 const context={document:{getElementById:get,createElement:makeNode,addEventListener(){}},window:{addEventListener(){}},confirm:()=>allow,crypto:{randomUUID:()=> '12345678-1234-1234-1234-123456789abc'},fetch:async(path:string,o:any)=>{
  if(path==='/health')return Response.json({version:'0.9.8',ok:true});if(path==='/status')return Response.json({backendVersion:'0.9.8'});
  if(path==='/api/v1/followup/contacts/'+id)return Response.json(profile);
  if(path==='/api/v1/followup/manual/'+id){const body=JSON.parse(o.body);requests.push(body);return Response.json({state:body.mode==='now'?'submitted':'scheduled',job:{dueAt:body.dueAt}})}
  if(path==='/api/v1/followup/queue')return Response.json({items:[],enabled:false,queued:0,capacity:100,dailyAttempted:0,dailyLimit:10});
  if(path.startsWith('/api/v1/followup/history'))return Response.json({items:[],nextCursor:null});
  return Response.json({error:'Not found'},{status:404});
 }};
 const ui=runInNewContext(dashboardJs+'\n;active=true;action=fn=>fn();notice=()=>{};({fuOpen})',context);
 await ui.fuOpen(id);assert.equal(get('fu-manual-send').disabled,false);
 get('fu-manual-mode').value='now';get('fu-manual-text').value='Halo Budi';allow=false;await get('fu-manual-form').listeners.submit({preventDefault(){}});assert.equal(requests.length,0);
 allow=true;await get('fu-manual-form').listeners.submit({preventDefault(){}});assert.equal(requests[0].mode,'now');assert.equal(requests[0].text,'Halo Budi');assert.match(get('fu-manual-result').textContent,/diserahkan/);
 get('fu-manual-text').value='Jadwal';get('fu-manual-mode').value='schedule';get('fu-manual-mode').listeners.change();assert.equal(get('fu-manual-date-wrap').hidden,false);const date=new Date(now+86400000+7*3600000).toISOString().slice(0,16);get('fu-manual-date').value=date;
 await get('fu-manual-form').listeners.submit({preventDefault(){}});assert.equal(requests[1].mode,'schedule');assert.equal(requests[1].dueAt,new Date(date+'+07:00').getTime());assert.match(get('fu-manual-result').textContent,/Dijadwalkan/);
});


test('overview failures visibly invalidate stale connection status and retain last successful sync time',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{addEventListener(){},textContent:'',className:'',hidden:true,disabled:false});return nodes.get(id)};
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},fetch:async(path:string)=>{calls.push(path);return Response.json({ok:true,version:'0.9.8'})}};
 const ui=runInNewContext(dashboardJs+`\n;active=true;let failSync=true;schedule=()=>{};refreshPanel=async()=>{if(failSync)throw Object.assign(Error('Unavailable'),{path:'/api/v1/overview',status:503});pill($('nav-status'),'WhatsApp · Online','good');pill($('session-pill'),'Online','good');$('status-stat').textContent='Online';syncSucceeded('')};({tick,action,setFail:v=>{failSync=v},failures:()=>pollFailures})`,ctx);
 await ui.tick();assert.equal(get('nav-status').textContent,'WhatsApp · Belum terverifikasi');assert.equal(get('nav-status').className,'pill warn');assert.equal(get('session-pill').textContent,'Status belum terverifikasi');assert.equal(get('status-stat').textContent,'Belum terverifikasi');assert.equal(get('sync-state').hidden,false);assert.match(get('sync-state').textContent,/HTTP 503/);assert.match(get('sync-state').textContent,/Belum ada sinkronisasi berhasil/);assert.equal(ui.failures(),1);
 ui.setFail(false);await ui.tick();assert.equal(ui.failures(),0);assert.equal(get('nav-status').textContent,'WhatsApp · Online');assert.equal(get('sync-state').hidden,true);
 ui.setFail(true);await ui.action(async()=>{});assert.equal(ui.failures(),1);assert.equal(get('nav-status').className,'pill warn');assert.match(get('sync-state').textContent,/Sinkronisasi berhasil terakhir:/);assert.doesNotMatch(get('sync-state').textContent,/Belum ada sinkronisasi berhasil/);
 assert.deepEqual(calls,['/health']); // status presentation adds no network requests
});


test('navigation during an active action loads only the latest destination and preserves loaded forms',async()=>{
 assert.match(dashboardHtml,/id="page-load-state"[^>]*role="status"[^>]*hidden/);
 const nodes=new Map<string,any>(),viewCalls:string[]=[];
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{addEventListener(){},textContent:'',value:'',className:'',hidden:true,disabled:false,setAttribute(){},removeAttribute(){}});return nodes.get(id)};
 const ctx={viewCalls,document:{getElementById:get,addEventListener(){}},window:{addEventListener(){},scrollTo(){}},fetch:async()=>Response.json({ok:true,version:'0.9.8'})};
 const ui=runInNewContext(dashboardJs+`\n;active=true;schedule=()=>{};refreshPanel=async()=>{};loadModulePage=async()=>{viewCalls.push('catalog')};loadPayment=async()=>{viewCalls.push('payment')};loadBot=async()=>{viewCalls.push('ai')};({showPage,action,loaded:page=>loadedViews.has(page),reset:()=>{generation++;active=false;showPage('dashboard',false)}})`,ctx);
 let release!:()=>void;const first=ui.action(()=>new Promise<void>(resolve=>{release=resolve}));
 ui.showPage('catalog');assert.equal(get('page-load-state').hidden,false);assert.match(get('page-load-state').textContent,/dimuat otomatis/);
 ui.showPage('payment');assert.deepEqual(viewCalls,[]);assert.equal(get('page-title').textContent,'Rekening & E-Wallet');
 release();await first;await new Promise(r=>setImmediate(r));assert.deepEqual(viewCalls,['payment']);assert.equal(get('page-load-state').hidden,true);assert.equal(ui.loaded('payment'),true);
 get('payment-instructions').value='Draft belum disimpan';
 const second=ui.action(()=>new Promise<void>(resolve=>{release=resolve}));ui.showPage('catalog');ui.showPage('payment');assert.equal(get('page-load-state').hidden,true);release();await second;await new Promise(r=>setImmediate(r));assert.deepEqual(viewCalls,['payment']);assert.equal(get('payment-instructions').value,'Draft belum disimpan');
 const third=ui.action(()=>new Promise<void>(resolve=>{release=resolve}));ui.showPage('ai');assert.equal(get('page-load-state').hidden,false);ui.reset();release();await third;await new Promise(r=>setImmediate(r));assert.deepEqual(viewCalls,['payment']);assert.equal(get('page-load-state').hidden,true);
});


test('workspace Refresh is page-aware, preserves drafts, and reports results only after sync',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{addEventListener(){},textContent:'',value:'',className:'',hidden:true,disabled:false,setAttribute(){},removeAttribute(){}});return nodes.get(id)};
 const ctx={calls,document:{getElementById:get,addEventListener(){}},window:{addEventListener(){},scrollTo(){}},fetch:async()=>Response.json({ok:true,version:'0.9.8'})};
 const ui=runInNewContext(dashboardJs+`\n;active=true;schedule=()=>{};let analyticsOk=true,overviewFail=false,invoiceFail=false;health=async()=>{calls.push('health')};refreshPanel=async(force)=>{calls.push('overview:'+force);if(overviewFail)throw Object.assign(Error('Unavailable'),{path:'/api/v1/overview',status:503});return analyticsOk};loadInvoices=async()=>{calls.push('invoices');if(invoiceFail)throw Error('Invoice gagal dimuat')};loadModulePage=loadBot=loadPayment=loadFaq=loadHandoffPage=loadCarts=async()=>{calls.push('UNSAFE reload')};({showPage,refreshActivePage,setPolling:v=>{polling=v},setAnalytics:v=>{analyticsOk=v},setOverviewFail:v=>{overviewFail=v},setInvoiceFail:v=>{invoiceFail=v}})`,ctx);
 ui.showPage('dashboard',false);assert.equal(get('refresh').textContent,'Refresh analisis');
 await ui.refreshActivePage();assert.deepEqual(calls.splice(0),['health','overview:true']);assert.equal(get('notice').textContent,'Analisis dan status sesi diperbarui.');
 ui.setAnalytics(false);await ui.refreshActivePage();assert.deepEqual(calls.splice(0),['health','overview:true']);assert.match(get('notice').textContent,/analisis belum diperbarui/);assert.equal(get('notice').className,'notice bad');
 ui.showPage('orders',false);get('invoice-search').value='INV-123';get('invoice-filter').value='pending';assert.equal(get('refresh').textContent,'Refresh invoice');
 await ui.refreshActivePage();assert.deepEqual(calls.splice(0),['health','invoices','overview:false']);assert.equal(get('invoice-search').value,'INV-123');assert.equal(get('invoice-filter').value,'pending');assert.match(get('notice').textContent,/Daftar invoice dan status sesi diperbarui/);
 ui.setInvoiceFail(true);await ui.refreshActivePage();assert.deepEqual(calls.splice(0),['health','invoices','overview:false']);assert.equal(get('notice').textContent,'Invoice gagal dimuat');assert.equal(get('notice').className,'notice bad');ui.setInvoiceFail(false);
 for(const [page,id] of [['catalog','product-name'],['ai','bot-welcome'],['faq','faq-rows'],['payment','payment-instructions'],['data','data-restore-confirm']]){
  ui.showPage(page,false);get(id).value='Draft belum disimpan';assert.equal(get('refresh').textContent,'Refresh status');
  await ui.refreshActivePage();assert.deepEqual(calls.splice(0),['health','overview:false']);assert.equal(get(id).value,'Draft belum disimpan');assert.match(get('notice').textContent,/draft tidak dimuat ulang/);
 }
 for(const page of ['whatsapp','diagnostics']){ui.showPage(page,false);await ui.refreshActivePage();assert.deepEqual(calls.splice(0),['health','overview:false']);assert.equal(get('notice').textContent,'Status sesi diperbarui.')}
 for(const page of ['inbox','crm']){ui.showPage(page,false);assert.equal(get('refresh').hidden,true);await ui.refreshActivePage();assert.deepEqual(calls.splice(0),[])}
 ui.showPage('payment',false);ui.setPolling(true);await ui.refreshActivePage();assert.deepEqual(calls.splice(0),[]);assert.match(get('notice').textContent,/Sinkronisasi otomatis sedang berjalan/);ui.setPolling(false);
 ui.setOverviewFail(true);await ui.refreshActivePage();assert.deepEqual(calls.splice(0),['health','overview:false']);assert.equal(get('notice').hidden,true);assert.match(get('sync-state').textContent,/HTTP 503/);assert.equal(get('refresh').disabled,false);
});

test('manual analytics refresh bypasses cache and distinguishes failed reads',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];let fail=false;
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{addEventListener(){},textContent:'',value:id==='analytics-period'?'7':'',hidden:false});return nodes.get(id)};
 const payload={contacts:2,incoming:3,bot:1,orders:1,revenue:2000,conversion:50,days:[],stages:[],products:[],note:'Analisis dimuat'};
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},fetch:async(path:string)=>{calls.push(path);return path==='/health'?Response.json({ok:true}):fail?Response.json({error:'Tidak tersedia'},{status:503}):Response.json(payload)}};
 const ui=runInNewContext(dashboardJs+`\n;active=true;analyticsBars=()=>{};renderAnalyticsProducts=()=>{};({loadAnalytics})`,ctx);
 assert.equal(await ui.loadAnalytics(true),true);assert.equal(await ui.loadAnalytics(),false);assert.equal(await ui.loadAnalytics(true),true);
 fail=true;assert.equal(await ui.loadAnalytics(true),false);assert.match(get('analytics-note').textContent,/HTTP 503/);
 assert.equal(calls.filter(p=>p==='/api/v1/analytics?days=7').length,3);
});

test('manual Refresh ignores duplicate clicks and an abandoned destination while waiting',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];let finishHealth!:()=>void;
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{addEventListener(){},textContent:'',value:'',className:'',hidden:true,disabled:false,setAttribute(){},removeAttribute(){}});return nodes.get(id)};
 const healthGate=new Promise<void>(resolve=>{finishHealth=resolve});
 const ctx={healthGate,calls,document:{getElementById:get,addEventListener(){}},window:{addEventListener(){},scrollTo(){}},fetch:async()=>Response.json({ok:true})};
 const ui=runInNewContext(dashboardJs+`\n;active=true;schedule=()=>{};health=async()=>{calls.push('health');await healthGate};refreshPanel=async()=>{calls.push('overview')};loadInvoices=async()=>{calls.push('invoices')};({showPage,refreshActivePage})`,ctx);
 ui.showPage('orders',false);const first=ui.refreshActivePage();assert.equal(get('refresh').disabled,true);await ui.refreshActivePage();assert.deepEqual(calls,['health']);
 ui.showPage('payment',false);get('payment-instructions').value='Draft';finishHealth();await first;
 assert.deepEqual(calls,['health','overview']);assert.equal(get('notice').hidden,true);assert.equal(get('payment-instructions').value,'Draft');assert.equal(get('refresh').disabled,false);
});

test('explicit AI and payment reloads preserve canceled and mid-request drafts',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];let allow=false,prompts=0,late=false,fail=false,release!:()=>void;
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{value:'',checked:false,hidden:false,disabled:false,textContent:'',addEventListener(){}});return nodes.get(id)};
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},confirm:()=>{prompts++;return allow},fetch:async(path:string)=>{
  calls.push(path);if(late)await new Promise<void>(r=>{release=r});if(fail)return Response.json({error:'Unavailable'},{status:503});
  return Response.json(path==='/api/v1/chatbot'?{welcome:'Server AI'}:{methods:[],instructions:'Server payment',expiryHours:24});
 }};
 const ui=runInNewContext(dashboardJs+'\n;active=true;({loadBot,loadPayment})',ctx);
 for(const [load,id,result] of [[ui.loadBot,'bot-welcome','bot-result'],[ui.loadPayment,'payment-instructions','payment-result']] as const){
  allow=false;await load();const saved=get(id).value;get(id).value='Draft';const count=calls.length;
  assert.equal(await load(false),false);assert.equal(prompts,0);assert.equal(await load(),false);assert.equal(calls.length,count);assert.equal(get(id).value,'Draft');assert.match(get(result).textContent,/Draft tetap aman/);
  allow=true;fail=true;await assert.rejects(load(),/Unavailable/);assert.equal(get(id).value,'Draft');fail=false;
  late=true;const pending=load();get(id).value='New draft';release();assert.equal(await pending,false);assert.equal(get(id).value,'New draft');late=false;
  await load();assert.equal(get(id).value,saved);const before=prompts;await load();assert.equal(prompts,before);prompts=0;
 }
});

test('FAQ reload detects raw draft changes and never replaces edits during fetch',async()=>{
 const nodes=new Map<string,any>();let allow=false,calls=0,late=false,release!:()=>void;
 function node(){return {value:'',textContent:'',children:[] as any[],append(...v:any[]){this.children.push(...v)},replaceChildren(...v:any[]){this.children=v},setAttribute(){},addEventListener(){}}}
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 const ctx={document:{getElementById:get,createElement:node,addEventListener(){}},window:{addEventListener(){}},confirm:()=>allow,fetch:async(path:string)=>{if(path!=='/api/v1/knowledge')return Response.json({ok:true});calls++;if(late)await new Promise<void>(r=>{release=r});return Response.json({items:[{question:'Q',answer:'A'}],revision:1})}};
 const ui=runInNewContext(dashboardJs+'\n;active=true;({loadFaq})',ctx);
 await ui.loadFaq();const field=get('faq-rows').children[0].children[1];field.value='Draft';
 assert.equal(await ui.loadFaq(),false);assert.equal(calls,1);assert.equal(field.value,'Draft');
 allow=true;late=true;const pending=ui.loadFaq();field.value='New draft';release();assert.equal(await pending,false);assert.equal(field.value,'New draft');
 late=false;await ui.loadFaq();assert.equal(get('faq-rows').children[0].children[1].value,'A');
});

test('catalog reload protects editor, selected photos, and FAQ across module revisions',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];let allow=false,revision=0,late=false,fail=false,release!:()=>void;
 function node(){return {value:'',checked:false,hidden:true,disabled:false,textContent:'',dataset:{},files:[] as any[],children:[] as any[],querySelectorAll(){return []},append(...v:any[]){this.children.push(...v)},replaceChildren(...v:any[]){this.children=v},setAttribute(){},reset(){},addEventListener(){}}}
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 const ctx={document:{getElementById:get,createElement:node,addEventListener(){}},window:{addEventListener(){}},confirm:()=>allow,fetch:async(path:string)=>{
  calls.push(path);if(path==='/api/v1/business-module')return Response.json({activeModule:'digital',revision});
  if(late)await new Promise<void>(r=>{release=r});if(fail)return Response.json({error:'Unavailable'},{status:503});return Response.json({items:[]});
 }};
 const ui=runInNewContext(dashboardJs+'\n;active=true;({loadModulePage,addFaqRow,markFaq:()=>{faqDirty=true},clearFaq:()=>{faqDirty=false;faqBaseline=faqSnapshot()},revision:()=>businessState?.revision})',ctx);
 await ui.loadModulePage();get('product-editor').hidden=false;get('product-name').value='Draft';const count=calls.length;
 assert.equal(await ui.loadModulePage(true),false);assert.equal(calls.length,count);assert.equal(get('product-name').value,'Draft');
 allow=true;revision=1;fail=true;await assert.rejects(ui.loadModulePage(true),/Unavailable/);assert.equal(get('product-editor').hidden,false);assert.equal(ui.revision(),0);fail=false;
 ui.addFaqRow('Q','Draft FAQ');ui.markFaq();assert.equal(await ui.loadModulePage(true),false);assert.equal(ui.revision(),0);ui.clearFaq();
 get('product-photo').files=[{name:'one.png'}];late=true;const pending=ui.loadModulePage(true);await new Promise(r=>setImmediate(r));get('product-photo').files=[{name:'two.png'}];release();assert.equal(await pending,false);assert.equal(ui.revision(),0);assert.equal(get('product-photo').files[0].name,'two.png');
 late=false;await ui.loadModulePage(true);assert.equal(ui.revision(),1);assert.equal(get('product-editor').hidden,true);
 get('product-photo').files=[{name:'pending.png'}];allow=false;const prior=calls.length;assert.equal(await ui.loadModulePage(true),false);assert.equal(calls.length,prior);
});

test('action lock survives follow-up overview, rejects duplicate writes and restores controls',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',disabled:false,attrs:{} as Record<string,string>,setAttribute(k:string,v:string){this.attrs[k]=v},removeAttribute(k:string){delete this.attrs[k]},addEventListener(){}});return nodes.get(id)};
 let finish!:()=>void;const gate=new Promise<void>(r=>{finish=r});
 const ctx={gate,calls,document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},fetch:async()=>Response.json({ok:true})};
 const ui=runInNewContext(dashboardJs+`\n;active=true;schedule=()=>{};refreshPanel=async()=>{calls.push('overview');await gate;sessionControlState={send:true,'reset-session':true,start:true,reconnect:false,stop:false}};({action,isBusy:()=>busy})`,ctx);
 const first=ui.action(async()=>{calls.push('write')},{controls:['payment-save','payment-load']});await new Promise(r=>setImmediate(r));
 assert.equal(ui.isBusy(),true);assert.equal(get('payment-save').disabled,true);assert.equal(get('payment-save').attrs['aria-busy'],'true');
 assert.equal(await ui.action(async()=>{calls.push('duplicate')}),false);assert.deepEqual(calls,['write','overview']);
 finish();assert.equal(await first,true);assert.equal(ui.isBusy(),false);assert.equal(get('payment-save').disabled,false);assert.equal(get('payment-save').attrs['aria-busy'],undefined);assert.equal(get('send').disabled,true);assert.equal(get('reconnect').disabled,false);
});

test('payment save reports verification state, prevents a duplicate and preserves a newer draft',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[];let saved:any={methods:[],instructions:'Initial',expiryHours:24},late=false,fail=false,release!:()=>void;
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{value:'',disabled:false,textContent:'',listeners:{} as Record<string,Function>,addEventListener(t:string,cb:Function){this.listeners[t]=cb}});return nodes.get(id)};
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},confirm:()=>true,fetch:async(path:string,o:any)=>{
 if(path==='/status')return Response.json({backendVersion:'0.9.8'});if(path==='/health')return Response.json({ok:true});
 if(path==='/api/v1/payment'){calls.push(o.method);if(o.method==='PUT'){saved=JSON.parse(o.body);return Response.json(saved)}if(late)await new Promise<void>(r=>{release=r});return fail?Response.json({error:'Unavailable'},{status:503}):Response.json(saved)}return Response.json({error:'Not found'},{status:404})}};
 const ui=runInNewContext(dashboardJs+'\n;active=true;refreshPanel=async()=>{};schedule=()=>{};({loadPayment})',ctx);await ui.loadPayment();
 get('payment-instructions').value='Save me';late=true;const submit=()=>get('payment-form').listeners.submit({preventDefault(){}});const first=submit();await new Promise(r=>setImmediate(r));
 assert.equal(get('payment-save').disabled,true);assert.match(get('payment-result').textContent,/Memverifikasi/);
 await submit();assert.equal(calls.filter(c=>c==='PUT').length,1);get('payment-instructions').value='New draft';release();await first;
 assert.equal(get('payment-save').disabled,false);assert.equal(get('payment-instructions').value,'New draft');assert.match(get('payment-result').textContent,/draft baru belum disimpan/);
 late=false;fail=true;await submit();assert.match(get('payment-result').textContent,/verifikasi belum berhasil/);assert.equal(get('payment-instructions').value,'New draft');assert.equal(get('payment-save').disabled,false);
});

test('old action completion cannot unlock or relabel controls after a new generation',async()=>{
 const nodes=new Map<string,any>();const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',disabled:false,addEventListener(){}});return nodes.get(id)};
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},fetch:async()=>Response.json({ok:true})};
 const ui=runInNewContext(dashboardJs+'\n;active=true;refreshPanel=async()=>{};schedule=()=>{};({action,reset:()=>{releaseActionLocks();generation++;busy=false},isBusy:()=>busy})',ctx);
 let oldDone!:()=>void,newDone!:()=>void;
 const old=ui.action(()=>new Promise<void>(r=>{oldDone=r}),{controls:['bot-save']});ui.reset();
 const fresh=ui.action(()=>new Promise<void>(r=>{newDone=r}),{controls:['bot-save']});oldDone();await old;assert.equal(ui.isBusy(),true);assert.equal(get('bot-save').disabled,true);
 newDone();await fresh;assert.equal(ui.isBusy(),false);assert.equal(get('bot-save').disabled,false);
});

 test('API errors provide actionable guidance and omit query strings from displayed paths',async()=>{
 const node={addEventListener(){}};const ctx={document:{getElementById:()=>node,addEventListener(){}},window:{addEventListener(){}},fetch:async()=>{throw Error('network')}};
 const ui=runInNewContext(dashboardJs+'\n;({apiError,api})',ctx);
 assert.match(ui.apiError({path:'/api/v1/products?cursor=private',status:503,message:'Unavailable'}),/HTTP 503.*Periksa Diagnostik/);
 assert.doesNotMatch(ui.apiError({path:'/api/v1/products?cursor=private',status:503,message:'Unavailable'}),/private/);
 assert.match(ui.apiError({path:'/upload',status:413,message:'Too large'}),/Kurangi ukuran/);
 await assert.rejects(ui.api('/status'),(e:any)=>e.status===0&&/Periksa koneksi internet/.test(ui.apiError(e)));
 });

test('responsive dashboard retains viewport, narrow-screen containment and touch accessibility rules',()=>{
 assert.match(dashboardHtml,/name="viewport" content="width=device-width,initial-scale=1"/);
 assert.ok(dashboardCss.includes('@media(max-width:340px)'));
 assert.ok(dashboardCss.includes('min-height:44px'));
 assert.ok(dashboardCss.includes('font-size:16px'));
 assert.ok(dashboardCss.includes('grid-column:2/-1;flex-wrap:wrap'));
 assert.ok(dashboardCss.includes('@media(prefers-reduced-motion:reduce)'));
});

test('onboarding guide provides six explicit navigation links without automatic setup or persisted completion',()=>{
 for(const id of ['whatsapp','ai','catalog','payment','faq','diagnostics'])assert.ok(dashboardHtml.includes('id="guide-'+id+'"'));
 assert.ok(dashboardHtml.includes('Panduan mulai menggunakan chatbot'));
 assert.ok(dashboardHtml.includes('tidak mengubah pengaturan secara otomatis'));
 assert.ok(dashboardJs.includes("for(const id of guidePages)$('guide-'+id).addEventListener('click',()=>showPage(id))"));
 assert.doesNotThrow(()=>new Function(dashboardJs));
});

test('analytics shares identical in-flight reads and rejects a superseded period response',async()=>{
 const nodes=new Map<string,any>(),calls:string[]=[],pending:{resolve:(r:Response)=>void;path:string}[]=[];
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{addEventListener(){},textContent:'',value:id==='analytics-period'?'7':'',hidden:false});return nodes.get(id)};
 const result=(contacts:number)=>Response.json({contacts,incoming:3,bot:1,orders:1,revenue:1000,conversion:50,days:[],stages:[],products:[],note:'Loaded'});
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},fetch:async(path:string)=>{if(!path.startsWith('/api/v1/analytics?'))return Response.json({ok:true,items:[]});calls.push(path);return new Promise<Response>(resolve=>pending.push({resolve,path}))}};
 const ui=runInNewContext(dashboardJs+'\n;active=true;analyticsBars=()=>{};renderAnalyticsProducts=()=>{};({loadAnalytics})',ctx);
 const first=ui.loadAnalytics(true),duplicate=ui.loadAnalytics(true);assert.equal(calls.length,1);
 pending[0].resolve(result(1));assert.equal(await first,true);assert.equal(await duplicate,true);
 const old=ui.loadAnalytics(true);get('analytics-period').value='30';const next=ui.loadAnalytics(true);assert.equal(calls.length,3);
 pending[2].resolve(result(30));assert.equal(await next,true);pending[1].resolve(result(7));assert.equal(await old,false);assert.equal(get('analytics-contacts').textContent,'30');
});

test('late unauthorized response from previous login cannot log out a newer dashboard session',async()=>{
 const nodes=new Map<string,any>(),headers:string[]=[];let release!:(r:Response)=>void;
 const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{addEventListener(){},textContent:'',value:''});return nodes.get(id)};
 const ctx={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},fetch:async(path:string,o:any)=>{if(path==='/health')return Response.json({ok:true});headers.push(o.headers.Authorization);return new Promise<Response>(r=>{release=r})}};
 const ui=runInNewContext(dashboardJs+'\n;active=true;token="old";let logouts=0;logout=()=>{logouts++;active=false;generation++};({api,newSession:()=>{generation++;token="new";active=true},state:()=>[active,logouts]})',ctx);
 const old=ui.api('/status');ui.newSession();release(Response.json({error:'Unauthorized'},{status:401}));await assert.rejects(old,/sesi dashboard sebelumnya/);assert.deepEqual(Array.from(ui.state()),[true,0]);assert.equal(headers[0],'Bearer old');
 const current=ui.api('/status');release(Response.json({error:'Unauthorized'},{status:401}));await assert.rejects(current,/Unauthorized/);assert.deepEqual(Array.from(ui.state()),[false,1]);
});

test('public dashboard branding renders safe client labels and preserves security policy, IDs and default branding',async()=>{
 const base=await dashboardResponse('/')!.text(),brand={name:'Asisten Aceh',owner:'Toko & Mitra',mark:'AM'};
 const r=dashboardResponse('/',brand)!;const html=await r.text();
 assert.match(html,/<title>Asisten Aceh<\/title>/);assert.match(html,/<span class="logo">AM<\/span>/);assert.match(html,/Toko &amp; Mitra/);
 assert.deepEqual([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]),[...base.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
 assert.match(r.headers.get('content-security-policy')??'',/frame-ancestors 'none'/);
 assert.equal(await dashboardResponse('/',{...brand,name:'<script>alert(1)</script>'})!.text(),base);
 assert.equal(await dashboardResponse('/dashboard.js',brand)!.text(),dashboardJs);
});


test('login authenticates independently of session storage, with 404-only legacy fallback',async()=>{
 const calls:string[]=[];let authResponse=Response.json({authenticated:true});let oldStatus=Response.json({status:'offline'});const el={addEventListener(){},textContent:'',className:''};
 const ctx={document:{getElementById:()=>el,addEventListener(){}},window:{addEventListener(){}},fetch:async(path:string)=>{if(path==='/health')return Response.json({ok:true});calls.push(path);return path==='/api/v1/auth/check'?authResponse:oldStatus}};
 const ui=runInNewContext(dashboardJs+'\n;({verifyAdminLogin,api,awaitSync:()=>{loginAwaitingSync=true},synced:()=>syncSucceeded("")})',ctx);
 await ui.verifyAdminLogin();assert.deepEqual(calls,['/api/v1/auth/check']);
 authResponse=Response.json({error:'Unauthorized'},{status:401});await assert.rejects(ui.verifyAdminLogin(),/Unauthorized/);assert.equal(calls.includes('/status'),false);
 authResponse=Response.json({error:'Service unavailable'},{status:503});await assert.rejects(ui.verifyAdminLogin(),/Service unavailable/);assert.equal(calls.includes('/status'),false);
 authResponse=Response.json({authenticated:false});await assert.rejects(ui.verifyAdminLogin(),/Respons autentikasi/);
 authResponse=Response.json({error:'Not found'},{status:404});await ui.verifyAdminLogin();assert.equal(calls.at(-1),'/status');
 ui.awaitSync();const count=calls.length;await assert.rejects(ui.api('/send','POST',{}),/belum terverifikasi/);await assert.rejects(ui.api('/probe'),/belum terverifikasi/);assert.equal(calls.length,count);
 ui.synced();oldStatus=Response.json({ok:true});await ui.api('/send','POST',{});assert.equal(calls.at(-1),'/send');
});
