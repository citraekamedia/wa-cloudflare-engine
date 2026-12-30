// Offline regression using actual workerd with the production compatibility date.
// No Google network requests or real keys, even if the project has local secrets.
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {stripTypeScriptTypes} from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const source=stripTypeScriptTypes(fs.readFileSync('src/gemini.ts','utf8')).replace(/^export /gm,'');
const script=source+`
export default {async fetch(req){
 const path=new URL(req.url).pathname,config={GEMINI_API_KEY:'synthetic-key'};
 if(path==='/compat'){
   let errorModeRejected=false;
   try{new Request('https://example.invalid',{redirect:'error'})}catch(e){errorModeRejected=e instanceof TypeError}
   return Response.json({errorModeRejected,manualMode:new Request('https://example.invalid',{redirect:'manual'}).redirect})
 }
 return Response.json(path==='/metadata'?await probeGeminiModel(config):await converse('Terima kasih',config));
}};
`;
let outbound=0,redirect=false;
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'gemini-runtime-test',modules:true,script,compatibilityDate:'2026-12-01',compatibilityFlags:['nodejs_compat'],outboundService:async req=>{
 outbound++;assert.equal(new URL(req.url).hostname,'generativelanguage.googleapis.com');assert.equal(req.headers.get('x-goog-api-key'),'synthetic-key');
 if(redirect)return new Response(null,{status:302,headers:{Location:'https://redirect.invalid/'}});
 if(req.method==='GET')return Response.json({name:'models/gemini-3.5-flash-lite',supportedGenerationMethods:['generateContent']});
 assert.equal(req.method,'POST');
 return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({kind:'chat',query:'',reply:'Sama-sama, Kak!'})}]}}]});
}}]}));
try{
 const request=async path=>{const response=await mf.dispatchFetch('http://example.test'+path);assert.equal(response.status,200);return response.json()};
 const c=await request('/compat');console.log('Compatibility',JSON.stringify(c));assert.equal(c.errorModeRejected,true);assert.equal(c.manualMode,'manual');
 const metadata=await request('/metadata');console.log('Metadata',metadata.ok,metadata.model);assert.equal(metadata.ok,true);
 const generate=await request('/generate');console.log('Generation',generate.ok);assert.equal(generate.ok,true);
 redirect=true;const rejected=await request('/generate');console.log('Redirect rejected',rejected.reason,rejected.code);assert.equal(rejected.code,302);assert.equal(outbound,3);
 console.log('4 workerd compatibility checks passed; no real network calls');
}finally{await mf.dispose()}
