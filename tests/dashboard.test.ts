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
