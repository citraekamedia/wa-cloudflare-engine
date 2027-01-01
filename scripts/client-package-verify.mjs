// Read-only structural and integrity check of a fresh local client draft.
// A self-consistent manifest is not a publisher signature; trust/review is still manual.
import {STORAGE_EPOCH} from '../src/version.ts';
import {createHash} from 'node:crypto';
import {lstatSync,realpathSync,readdirSync,readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {validateDistributionList,validateDependencyLock,validateSecretExample} from './release-gate.mjs';
import {validateDedicatedConfig} from './client-preflight.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const required=['README.md','wrangler.jsonc','package.json','package-lock.json','.dev.vars.example','.node-version','scripts/client-distribution-files.json','docs/CLIENT-QUICKSTART.md'];
const masterDocs=new Set(['docs/AUDIT.md','docs/CLOUDFLARE-GITHUB.md','docs/DEDICATED-CLIENT.md','docs/RELEASE-GATE.md','docs/TEST-RESULTS.md','docs/npm-audit.json']);
const limit=32*1024*1024;
const keys=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...k].sort().join(',');
const fail=()=>{throw Error('Integritas atau struktur paket dedicated tidak valid.')};
function regular(path,max){
 const stat=lstatSync(path);
 if(!stat.isFile()||stat.nlink!==1||stat.size>max||realpathSync(path)!==path)fail();
 const bytes=readFileSync(path);if(bytes.length!==stat.size)fail();return bytes;
}
const json=b=>JSON.parse(b.toString('utf8'));
export function validatePackageManifest(manifest){
 const fields=['schema','type','sourceCommit','masterInventoryDigest','workerName','sourceVersion','storageEpoch','files','inventoryDigest','omittedMasterDocs','sourceHistoryIncluded','untrackedFilesIncluded','reviewRequired','canDeploy','canPublish'];
 if(!keys(manifest,fields)||manifest.schema!==1||manifest.type!=='dedicated-client-review'||typeof manifest.sourceCommit!=='string'||! /^[a-f0-9]{40}$/.test(manifest.sourceCommit)||/^0+$/.test(manifest.sourceCommit)||!digest(manifest.masterInventoryDigest)||!digest(manifest.inventoryDigest)||manifest.storageEpoch!==STORAGE_EPOCH||manifest.sourceHistoryIncluded!==false||manifest.untrackedFilesIncluded!==false||manifest.reviewRequired!==true||manifest.canDeploy!==false||manifest.canPublish!==false||!Array.isArray(manifest.files)||manifest.files.length>1000)fail();
 if(!Array.isArray(manifest.omittedMasterDocs)||!isDeepStrictEqual(manifest.omittedMasterDocs,[...new Set(manifest.omittedMasterDocs)].sort())||manifest.omittedMasterDocs.some(p=>!masterDocs.has(p)))fail();
 const paths=manifest.files.map(item=>{
  if(!keys(item,['path','bytes','sha256'])||!Number.isSafeInteger(item.bytes)||item.bytes<0||item.bytes>16*1024*1024||!digest(item.sha256))fail();
  return item.path;
 });
 validateDistributionList(paths);
 if(required.some(p=>!paths.includes(p))||paths.some(p=>masterDocs.has(p))||hash(JSON.stringify(manifest.files))!==manifest.inventoryDigest||manifest.files.reduce((n,f)=>n+f.bytes,0)>limit)fail();
 return paths;
}
export function verifyClientPackageContents(manifest,files){
 const paths=validatePackageManifest(manifest);
 if(!(files instanceof Map)||!isDeepStrictEqual([...files.keys()].sort(),paths))fail();
 const content=new Map();
 for(const item of manifest.files){
  const bytes=files.get(item.path);
  if(!Buffer.isBuffer(bytes)||bytes.length!==item.bytes||hash(bytes)!==item.sha256)fail();
  if(required.includes(item.path))content.set(item.path,bytes);
 }
 if(!isDeepStrictEqual(json(content.get('scripts/client-distribution-files.json')),paths))fail();
 const config=json(content.get('wrangler.jsonc'));validateDedicatedConfig(config);
 if(config.name!==manifest.workerName||!config.vars)fail();
 const pkg=json(content.get('package.json'));if(pkg.version!==manifest.sourceVersion)fail();
 validateDependencyLock(pkg,json(content.get('package-lock.json')),content.get('.node-version').toString('utf8'));
 validateSecretExample(content.get('.dev.vars.example').toString('utf8'));
 if(!content.get('README.md').equals(Buffer.from('# '+config.name+'\n\n'+content.get('docs/CLIENT-QUICKSTART.md').toString('utf8'))))fail();
 return {status:'integrity-pass-review-only',workerName:config.name,sourceCommit:manifest.sourceCommit,sourceVersion:pkg.version,fileCount:paths.length,inventoryDigest:manifest.inventoryDigest,signatureVerified:false,canDeploy:false,canPublish:false};
}
export function loadVerifiedClientPackage(target){
 if(typeof target!=='string'||!target.trim())fail();
 const root=resolve(target);
 if(realpathSync(root)!==root||!lstatSync(root).isDirectory()||!isDeepStrictEqual(readdirSync(root).sort(),['client-package-manifest.json','source']))fail();
 const manifestBytes=regular(resolve(root,'client-package-manifest.json'),1024*1024),manifest=json(manifestBytes),paths=validatePackageManifest(manifest);
 const source=resolve(root,'source'),expected=new Set(paths),directories=new Set(['.']);
 for(const p of paths)for(let d=dirname(p);d!=='.';d=dirname(d))directories.add(d.replaceAll('\\','/'));
 const seen=new Set();
 function walk(dir,rel){
  if(!directories.has(rel)||!lstatSync(dir).isDirectory()||realpathSync(dir)!==dir)fail();
  for(const name of readdirSync(dir)){
   const child=rel==='.'?name:rel+'/'+name,physical=resolve(dir,name),stat=lstatSync(physical);
   if(stat.isDirectory())walk(physical,child);
   else {if(!stat.isFile()||!expected.has(child)||realpathSync(physical)!==physical)fail();seen.add(child)}
  }
 }
 walk(source,'.');if(seen.size!==paths.length)fail();
 const files=new Map();
 for(const item of manifest.files)files.set(item.path,regular(resolve(source,item.path),item.bytes));
 const result=verifyClientPackageContents(manifest,files);
 return {root,manifest,manifestBytes,files,result};
}
export function verifyClientPackage(target){return loadVerifiedClientPackage(target).result}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==3)fail();
  console.log(JSON.stringify(verifyClientPackage(process.argv[2]),null,2));
 }catch{console.error('Verifikasi draft gagal. Gunakan paket lengkap yang belum diubah atau diinstal. Tidak ada deploy.');process.exitCode=1}
}
