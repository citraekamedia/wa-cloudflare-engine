// Run after npm run build. Full bundled Worker, synthetic token and isolated
// SQLite Durable Object. No WhatsApp socket, Gemini key or remote deployment.
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const token='synthetic-local-token-only-for-regression-tests';
const dist=path.resolve('dist'),wasm=fs.readdirSync(dist).find(x=>x.endsWith('-nosimd.wasm'));
assert.ok(wasm,'Run npm run build before the runtime smoke');
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{
 name:'release-runtime-test',modules:[{type:'ESModule',path:path.join(dist,'index.js')},{type:'CompiledWasm',path:path.join(dist,wasm)}],modulesRoot:dist,
 compatibilityDate:'2026-12-01',compatibilityFlags:['nodejs_compat'],
 durableObjects:{SESSION:{className:'WhatsAppSession',useSQLite:true}},
 bindings:{API_TOKEN:token},
 outboundService:async()=>{throw Error('Unexpected outbound request in offline smoke')}
}]}));
try{
 const req=async(endpoint,{method='GET',body,auth=true,status=200}={})=>{
  const response=await mf.dispatchFetch('http://example.test'+endpoint,{method,headers:{...(auth?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal(response.status,status,endpoint);
  return response;
 };
 const get=async(endpoint,options)=> (await req(endpoint,options)).json();
 assert.equal((await get('/health',{auth:false})).version,'0.7.5');
 await req('/status',{auth:false,status:401});
 await req('/__internal/watchdog',{method:'POST',status:404});
 const s=await get('/status');assert.equal(s.backendVersion,'0.7.5');assert.equal(s.status,'offline');
 assert.equal(s.runtimeSavings.incomingAccepted,0);assert.equal(s.runtimeSavings.authWritesAvoided,0);
 assert.equal((await get('/api/v1/overview')).status.runtimeSavings.incomingDuplicates,0);
 assert.match(await(await req('/',{auth:false})).text(),/Efisiensi Cloudflare/);
 const probe=await get('/probe');assert.equal(probe.crypto,true);assert.equal(probe.storage,true);
 assert.deepEqual((await get('/api/v1/invoices')).items,[]);
 const cfg={enabled:true,adminPhone:'6281234567890',onFallback:true,onOrder:true,onPayment:true,pauseOnOrder:false,pauseOnPayment:true};
 await get('/api/v1/handoff-settings',{method:'PUT',body:cfg});
 assert.deepEqual(await get('/api/v1/handoff-settings'),cfg);
 const handoff=await get('/api/v1/handoff-settings/test',{method:'POST',body:{}});
 assert.deepEqual(handoff,{state:'not_sent',reason:'offline'});
 await req('/api/v1/handoff-settings/test',{method:'POST',body:{},status:429});
 await req('/send',{method:'POST',body:{phone:'6281234567890',text:'local synthetic test'},status:409});
 assert.deepEqual((await get('/api/v1/handoffs')).items,[]);
 console.log('14 full-worker local assertions passed: versions, auth, runtime, savings, invoice/handoff routes, offline send guard. No external sends.');
}finally{await mf.dispose()}
