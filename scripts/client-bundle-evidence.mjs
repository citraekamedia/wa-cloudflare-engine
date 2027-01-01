// Offline attribution of two exactly reviewed Wrangler virtual modules and
// compiled WASM structure. No WASM instantiation, execution, or network.
import {sha256,jsonBytes,packageName} from './client-sbom.mjs';
const fail=()=>{throw Error('Unsafe or incomplete binary build evidence')};
const own=(o,k)=>Object.hasOwn(o,k);
export const WRANGLER_REVIEW=Object.freeze({
 version:'4.177.0',integrity:'sha512-VsIQ3DouDuQjOP2QoZJXFp4oSKqC0qT35qURLRTXcxlWQFx15ct70J+KyUCDxh1+oP8HeyKteG1qTH6o1fCpGA==',
 repo:'cloudflare/workers-sdk',commit:'5ef4788da6772ffaf71be38a9f3726126803e417',
 path:'packages/wrangler/src/deployment-bundle/esbuild-plugins/hybrid-nodejs-compat.ts',
 blob:'efc699750c26d8d2965d7b818f44ec4ea5f5ecee',sourceSha256:'d994b89f471c1b0c38afcfb33f39b1b3ac74a5365a34cd6c2074da6a2abd90dd',
 license:'MIT OR Apache-2.0',
 scope:'Pinned upstream handler generates a virtual ESM require wrapper; this is attribution, not npm binary provenance or runtime capability proof.'
});
const SHIMS=Object.freeze({
 'node-built-in-modules:child_process':'1a1192768319beee5c1602a2b442670c3bca4b3643ac6a8124427d672b844f84',
 'node-built-in-modules:fs':'8bebf5a90b993fa958227aad9bc28a4b358311d74e7d05f0ba4b0572acaff1d5'
});
const safeName=s=>typeof s==='string'&&s.length<=180&&/^[A-Za-z0-9_.$:@/+-]+$/.test(s)&&!/(?:secret|token|credential|\.env|\.dev\.vars)/i.test(s)&&!s.startsWith('/')&&!s.includes('..');
const safeSymbol=s=>safeName(s)?s:'sha256:'+sha256(String(s));
export function reviewedWranglerInput(raw,lock,bytesInOutput,meta){
 const w=lock?.packages?.['node_modules/wrangler'];
 if(!own(SHIMS,raw)||sha256(raw)!==SHIMS[raw]||w?.version!==WRANGLER_REVIEW.version||w?.integrity!==WRANGLER_REVIEW.integrity||w.license!==WRANGLER_REVIEW.license)return null;
 const name=raw.slice('node-built-in-modules:'.length),input=meta?.inputs?.[raw];
 // Record actual graph edges, without revealing other arbitrary paths.
 const imports=Array.isArray(input?.imports)?input.imports.map(x=>({path:safeSymbol(x.path),kind:safeSymbol(x.kind),external:x.external===true})):null;
 const importers=Object.entries(meta?.inputs??{}).filter(([,v])=>Array.isArray(v?.imports)&&v.imports.some(x=>x.path===raw)).map(([p])=>safeSymbol(p)).sort();
 return {id:raw,inputIdSha256:SHIMS[raw],bytesInOutput,builtin:name,provider:'wrangler-generated-node-require-shim',sourceBlob:WRANGLER_REVIEW.blob,license:WRANGLER_REVIEW.license,imports,importers,graphObserved:imports!==null&&imports.length>0&&importers.length>0};
}
export function inspectWasmStructure(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length<8||bytes.length>16*1024*1024||!bytes.subarray(0,8).equals(Buffer.from([0,97,115,109,1,0,0,0])))fail();
 let pos=8;const sections=[];const decode=new TextDecoder('utf-8',{fatal:true});
 function uint(limit){let n=0;for(let i=0;i<5;i++){if(pos>=limit)fail();const b=bytes[pos++];n+=(b&127)*2**(7*i);if(n>0xffffffff)fail();if(!(b&128))return n}fail()}
 while(pos<bytes.length){
  if(sections.length>=256)fail();
  const id=bytes[pos++],size=uint(bytes.length),start=pos,end=start+size;
  if(id>13||end>bytes.length)fail();
  let customName=null;
  if(id===0){const len=uint(end);if(len>1024||pos+len>end)fail();customName=safeSymbol(decode.decode(bytes.subarray(pos,pos+len)))}
  sections.push({id,customName,bytes:size,sha256:sha256(bytes.subarray(start,end))});pos=end;
 }
 // Compiles/validates format only. No WebAssembly.Instance or imports supplied.
 const mod=new WebAssembly.Module(bytes),imports=WebAssembly.Module.imports(mod),exports=WebAssembly.Module.exports(mod);
 if(imports.length>4096||exports.length>4096)fail();
 const imp=imports.map(x=>({module:safeSymbol(x.module),name:safeSymbol(x.name),kind:x.kind})),exp=exports.map(x=>({name:safeSymbol(x.name),kind:x.kind}));
 return {format:'wasm-v1',bytes:bytes.length,sha256:sha256(bytes),sections,importCount:imp.length,exportCount:exp.length,imports:imp,exports:exp,instantiated:false,embeddedComponentsComplete:false};
}
export function outputExternalImports(meta){
 const outputs=Object.entries(meta.outputs??{}).filter(([p])=>p.replaceAll('\\','/').split('/').at(-1)==='index.js');
 const imports=outputs[0]?.[1]?.imports;
 if(imports===undefined)return [];
 if(!Array.isArray(imports)||imports.length>4096)fail();
 return imports.map(x=>({path:safeSymbol(x.path),kind:safeSymbol(x.kind),external:x.external===true})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
export function buildObservedSbom({lock,observed,outputs,wasm,lockSha256,sourceNativeSbomSha256}){
 const prop=(name,value)=>({name:'wa-cloudflare:'+name,value:String(value)});
 const components=observed.observedNpmInputs.map(x=>({type:'library','bom-ref':'npm-path:'+x.path,name:packageName(x.path),version:x.version,licenses:[{license:{name:x.license}}],properties:[prop('bytesInOutput',x.bytesInOutput),prop('evidence','positive esbuild bytes; npm lock declared license')]}));
 for(const x of observed.reviewedWranglerInputs)components.push({type:'file','bom-ref':'virtual:'+x.id,name:x.id,licenses:[{license:{name:x.license}}],properties:[prop('sourceBlob',x.sourceBlob),prop('bytesInOutput',x.bytesInOutput),prop('evidence','generated virtual input; source reviewed, binary provenance not attested')]});
 for(const x of outputs)components.push({type:'file','bom-ref':'output:'+x.file,name:x.file,hashes:[{alg:'SHA-256',content:x.sha256}],properties:[prop('bytes',x.bytes),prop('evidence',x.source?'source-byte-matched WASM; embedded composition incomplete':'exact generated JS')]});
 const core=lock.packages['node_modules/baileys-core'];if(!core||core.version!=='0.6.1'||!core.integrity)fail();
 const ref='observed-worker-bundle';
 return {bomFormat:'CycloneDX',specVersion:'1.6',version:1,metadata:{component:{type:'application','bom-ref':ref,name:'WA Cloudflare Engine observed dry-run'},properties:[prop('lockSha256',lockSha256),prop('supplementalNativeSbomSha256',sourceNativeSbomSha256),prop('wasmSourceVersion',core.version),prop('wasmStructureSha256',sha256(jsonBytes(wasm))),prop('scope','observed output only; not complete embedded/native/dependency provenance'),prop('unmappedInputs',observed.unmappedInputs)]},components,compositions:[{aggregate:'incomplete',assemblies:[ref]}]};
}
