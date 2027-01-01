import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {UPSTREAM_PATH,NATIVE_SBOM_PATH,UPSTREAM_INDEX_PATH,STAGE8_GAPS,upstreamFilePaths,verifyUpstreamMetadata,auditUpstream} from '../scripts/client-upstream-license.mjs';
import {mapBundleInputs} from '../scripts/client-readiness.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const d=JSON.parse(read(UPSTREAM_PATH)),files=()=>new Map([...upstreamFilePaths(d),NATIVE_SBOM_PATH,UPSTREAM_INDEX_PATH].map(p=>[p,read(p)]));
const bytes=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
test('all stage 8 locations and LGPL lock entries mapped with byte-verified upstream source, no clearance',()=>{
 const result=verifyUpstreamMetadata(files());assert.equal(result.stage8GapsSourceMapped,12);assert.equal(result.lgplSourceMapped,14);assert.equal(result.legalFileCount,12);assert.equal(result.rustNoticeEntries,94);assert.equal(result.nativeRecipeEntries,28);assert.equal(result.commercialClearance,false);assert.equal(result.sourceTarballAttested,false);assert.equal(result.completeNativeNotices,false);
 assert.equal(d.entries.length,25);assert.deepEqual(d.entries.filter(e=>e.stage8Gap).map(e=>e.path),STAGE8_GAPS);
 assert.deepEqual(d.entries.filter(e=>e.name==='@cloudflare/workers-types').map(e=>e.version),['5.20261225.1','5.20261217.1','5.20261217.1']);
 const native=JSON.parse(read(NATIVE_SBOM_PATH));assert.equal(native.components.length,122);assert.equal(native.compositions[0].aggregate,'incomplete');
});
test('upstream verifier rejects changed license bytes, version mapping, omitted LGPL or forged source manifest',()=>{
 for(const modify of [
  d=>d.entries.pop(),d=>d.entries[0].source.repo='unknown/project',d=>d.entries.find(e=>e.path.includes('miniflare/node_modules')).source.tag='v1.20261225.1',
  d=>d.entries.find(e=>e.lgpl).license='MIT',d=>d.manifests[0].base64='AAAA',d=>d.legalFiles[0].file='../../secrets.txt',d=>d.releaseMappings.pop(),d=>d.nativeReferences.pop()
 ]){const m=files(),v=structuredClone(d);modify(v);m.set(UPSTREAM_PATH,bytes(v));assert.throws(()=>auditUpstream(m))}
 const m=files();m.set(d.legalFiles[0].file,Buffer.from('substituted'));assert.throws(()=>verifyUpstreamMetadata(m));
 const n=files();n.set(NATIVE_SBOM_PATH,Buffer.from('{}'));assert.throws(()=>verifyUpstreamMetadata(n));
});
test('bundle metafile resolves nested lock locations, excludes zero-byte inputs, identifies LGPL and unknowns',()=>{
 const lock=JSON.parse(read('package-lock.json')),root='/tmp/synthetic-wa-stage9',map={outputs:{'dist/index.js':{bytes:100,inputs:{
  'src/index.ts':{bytesInOutput:5},'node_modules/baileys-core/dist/index.js':{bytesInOutput:20},
  'node_modules/miniflare/node_modules/@cloudflare/workers-types/index.js':{bytesInOutput:3},
  'node_modules/@img/sharp-libvips-linux-x64/lib/a.js':{bytesInOutput:1},
  'node_modules/wrangler/bin/index.js':{bytesInOutput:0},'<define:test>':{bytesInOutput:1},'/somewhere/else.js':{bytesInOutput:1}
 }}}};
 const result=mapBundleInputs(map,lock,root);assert.equal(result.positiveInputs,6);assert.equal(result.projectInputs,1);assert.equal(result.virtualInputs,1);assert.equal(result.unmappedInputs,1);assert.equal(result.unmappedInputHints[0].hint,'else.js');assert.equal(result.unmappedInputHints[0].kind,'outside-root');assert.match(result.unmappedInputHints[0].inputIdSha256,/^[0-9a-f]{64}$/);assert.deepEqual(result.lgplObserved,['node_modules/@img/sharp-libvips-linux-x64']);assert.deepEqual(result.devObserved,['node_modules/miniflare/node_modules/@cloudflare/workers-types']);assert.ok(!result.observedNpmInputs.some(e=>e.path==='node_modules/wrangler'));
 const renamed=structuredClone(map);renamed.outputs['dist/other.js']=renamed.outputs['dist/index.js'];delete renamed.outputs['dist/index.js'];assert.throws(()=>mapBundleInputs(renamed,lock,root));
});

test('exact Wrangler virtual names match Stage 9 hashes and cannot be generalized to other inputs',()=>{
 const lock=JSON.parse(read('package-lock.json')),root='/tmp/synthetic-wa-stage10';
 const ids=['node-built-in-modules:child_process','node-built-in-modules:fs'];
 const meta={inputs:{[ids[0]]:{imports:[{path:'child_process',kind:'import-statement',external:true}]},[ids[1]]:{imports:[{path:'fs',kind:'import-statement',external:true}]},'src/index.ts':{imports:ids.map(path=>({path,kind:'require-call'}))}},outputs:{'dist/index.js':{bytes:500,inputs:{'node_modules/baileys-core/dist/index.js':{bytesInOutput:100},[ids[0]]:{bytesInOutput:181},[ids[1]]:{bytesInOutput:150},'node-built-in-modules:net':{bytesInOutput:1}}}}};
 const r=mapBundleInputs(meta,lock,root);assert.equal(r.reviewedWranglerInputs.length,2);assert.ok(r.reviewedWranglerInputs.every(x=>x.graphObserved));assert.equal(r.unmappedInputs,1);
 assert.deepEqual(r.reviewedWranglerInputs.map(x=>x.bytesInOutput),[181,150]);
 lock.packages['node_modules/wrangler'].version='4.177.1';assert.equal(mapBundleInputs(meta,lock,root).unmappedInputs,3);
});
test('WASM structural inventory validates format without instantiating a module',async()=>{
 const {inspectWasmStructure}=await import('../scripts/client-bundle-evidence.mjs');
 const wasm=Buffer.from([0,97,115,109,1,0,0,0,0,4,1,120,1,2]);
 const r=inspectWasmStructure(wasm);assert.equal(r.sections.length,1);assert.equal(r.sections[0].customName,'x');assert.equal(r.importCount,0);assert.equal(r.instantiated,false);assert.equal(r.embeddedComponentsComplete,false);
 for(const bytes of [Buffer.from([0,97,115,109,1,0,0,0,0,99]),Buffer.from([0,97,115,109,1,0,0,0,1,1,255]),Buffer.from('bad')])assert.throws(()=>inspectWasmStructure(bytes));
});
