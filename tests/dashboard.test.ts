import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dashboardResponse,dashboardJs,dashboardHtml} from '../src/dashboard.ts';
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
 assert.doesNotMatch(dashboardJs,/(localStorage|sessionStorage|innerHTML|https?:\/\/)/);
 assert.match(dashboardJs,/Authorization:'Bearer '\+token/);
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
