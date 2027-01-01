// Observe a local Wrangler dry-run bundle; never run deploy, access an account,
// execute unknown binary code, or infer complete binary/native provenance.
import {readFileSync,readdirSync,realpathSync} from 'node:fs';
import {resolve,relative,isAbsolute,sep,basename} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {runGate,inspectBundle} from './release-gate.mjs';
import {readRegularFile,writePrivateReviewFile} from './client-notices.mjs';
import {sha256,jsonBytes} from './client-sbom.mjs';
import {reviewedWranglerInput,WRANGLER_REVIEW,inspectWasmStructure,outputExternalImports,buildObservedSbom} from './client-bundle-evidence.mjs';
const defaultRoot=fileURLToPath(new URL('../',import.meta.url));
const fail=()=>{throw Error('Incomplete or unsafe dry-run bundle evidence');};
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
function within(root,p){const r=relative(root,p);return r&&!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep)?r.replaceAll(sep,'/'):null}
export function mapBundleInputs(meta,lock,root){
 if(!obj(meta)||!obj(meta.outputs)||Object.keys(meta.outputs).length>100||!obj(lock.packages))fail();
 const keys=Object.keys(meta.outputs),js=keys.filter(p=>basename(p.replaceAll('\\','/'))==='index.js');
 if(js.length!==1)fail();
 const out=meta.outputs[js[0]];if(!obj(out)||!obj(out.inputs)||!Number.isSafeInteger(out.bytes)||out.bytes<=0||Object.keys(out.inputs).length>20000)fail();
 const lockPaths=Object.keys(lock.packages).filter(p=>p).sort((a,b)=>b.length-a.length),packages=new Map();let projectInputs=0,unmappedInputs=0,virtualInputs=0,positiveInputs=0;const unmappedInputHints=[],reviewedWranglerInputs=[];
 const recordUnmapped=(raw,p,bytesInOutput)=>{unmappedInputs++;const candidate=p??basename(raw.replaceAll('\\','/'));const safe=/^[A-Za-z0-9@._/-]+\.(?:[cm]?js|ts|wasm)$/.test(candidate)&&!/(?:secret|token|credential|\.env|\.dev\.vars)/i.test(candidate)&&candidate.length<=180;unmappedInputHints.push({kind:p?'unmapped-root':'outside-root',hint:safe?candidate:null,inputIdSha256:sha256(raw),bytesInOutput});};
 for(const [raw,v] of Object.entries(out.inputs)){
  if(!obj(v)||!Number.isSafeInteger(v.bytesInOutput)||v.bytesInOutput<0||raw.length>4096)fail();
  if(!v.bytesInOutput)continue;
  positiveInputs++;
  const reviewed=reviewedWranglerInput(raw,lock,v.bytesInOutput,meta);if(reviewed){reviewedWranglerInputs.push(reviewed);continue;}
  const normalized=raw.replaceAll('\\','/');
  if(/^(?:<[^>]+>|node:|cloudflare:|workerd:)/.test(normalized)){virtualInputs++;continue;}
  const p=within(root,resolve(root,normalized));if(!p){recordUnmapped(raw,null,v.bytesInOutput);continue;}
  const hit=lockPaths.find(k=>p.startsWith(k+'/'));
  if(hit){const e=lock.packages[hit],row=packages.get(hit)??{path:hit,version:e.version,license:e.license??'UNKNOWN',dev:e.dev===true,optional:e.optional===true,inputs:0,bytesInOutput:0};row.inputs++;row.bytesInOutput+=v.bytesInOutput;packages.set(hit,row);}
  else if(/^(?:src|scripts)\//.test(p))projectInputs++;
  else recordUnmapped(raw,p,v.bytesInOutput);
 }
 const rows=[...packages.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 if(!rows.length||!positiveInputs)fail();
 return {jsBytesReported:out.bytes,positiveInputs,projectInputs,virtualInputs,unmappedInputs,reviewedWranglerInputs:reviewedWranglerInputs.sort((a,b)=>a.id.localeCompare(b.id)),unmappedInputHints:unmappedInputHints.sort((a,b)=>a.inputIdSha256.localeCompare(b.inputIdSha256)),observedNpmInputs:rows,lgplObserved:rows.filter(x=>/LGPL/i.test(x.license)).map(x=>x.path),devObserved:rows.filter(x=>x.dev).map(x=>x.path)};
}
export function buildBundleReview(root=defaultRoot){
 root=realpathSync(root);const gate=runGate(['--inventory'],root,()=>{}),config=JSON.parse(readRegularFile(resolve(root,'wrangler.jsonc'),65536)),lockBytes=readRegularFile(resolve(root,'package-lock.json'),4*1024*1024),lock=JSON.parse(lockBytes);
 const metaBytes=readRegularFile(resolve(root,'dist/bundle-meta.json'),16*1024*1024);
 const meta=JSON.parse(metaBytes),observed=mapBundleInputs(meta,lock,root),bundle=inspectBundle(root),dist=resolve(root,'dist');
 const native=readdirSync(dist).filter(p=>/\.(?:wasm|node|so(?:\.\d+)*|dylib|dll)$/i.test(p));
 if(native.length!==1||!/-nosimd\.wasm$/.test(native[0]))fail();
 const wasm=readRegularFile(resolve(dist,native[0]),16*1024*1024),source=readRegularFile(resolve(root,'node_modules/baileys-core/dist/wasm/nosimd.wasm'),16*1024*1024),js=readRegularFile(resolve(dist,'index.js'),16*1024*1024);
 if(wasm.length<8||!wasm.subarray(0,8).equals(Buffer.from([0,97,115,109,1,0,0,0]))||!wasm.equals(source))fail();
 const structure=inspectWasmStructure(wasm),sourceNativeSbomSha256=sha256(readRegularFile(resolve(root,'docs/CLIENT-NATIVE-SBOM.cdx.json'),4*1024*1024));
 const result={schema:2,kind:'local-dry-run-bundle-review',sourceCommit:gate.commit,sourceInventoryDigest:gate.inventoryDigest,configKind:gate.configKind,workerName:config.name,lockSha256:sha256(lockBytes),metafileSha256:sha256(metaBytes),outputs:[{file:'index.js',bytes:js.length,sha256:sha256(js)},{file:native[0],bytes:wasm.length,sha256:sha256(wasm),source:'node_modules/baileys-core/dist/wasm/nosimd.wasm',sourceBytesMatched:true}],...observed,wranglerAttribution:WRANGLER_REVIEW,outputImports:outputExternalImports(meta),wasmStructure:structure,sourceNativeSbomSha256,jsSizeMatchesMetafile:js.length===observed.jsBytesReported,gzipBytes:bundle.gzipBytes,
  scope:'observed local dry-run only; dynamic/external/embedded native components and all-platform completeness not attested',commercialClearance:false,accountVerified:false,canDeploy:false,canPublish:false,canResetSession:false};
 const binarySbom=buildObservedSbom({lock,observed,outputs:result.outputs,wasm:structure,lockSha256:result.lockSha256,sourceNativeSbomSha256});
 const bound={...result,observedSbomSha256:sha256(jsonBytes(binarySbom))};
 return {...bound,bundleReviewDigest:sha256(jsonBytes(bound)),observedSbom:binarySbom};
}
export function runClientReadiness(args,root=defaultRoot,out=console.log){
 if(!(args.length===1&&args[0]==='--check'||args.length===2&&args[0]==='--report'))fail();
 const result=buildBundleReview(root);
 if(args[0]==='--report')writePrivateReviewFile(args[1],root,jsonBytes(result));
 out(JSON.stringify(result,null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{runClientReadiness(process.argv.slice(2))}catch{console.error('Dry-run component review failed; check local metafile and exact WASM source. No deployment.');process.exitCode=1}}
