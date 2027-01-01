// Lockfile license metadata inventory only; not a legal clearance or full notices audit.
import {readFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
const defaultRoot=fileURLToPath(new URL('../',import.meta.url));
const unknown='UNKNOWN';
export function licenseInventory(lock){
 if(!lock||lock.lockfileVersion!==3||!lock.packages||typeof lock.packages!=='object'||Array.isArray(lock.packages))throw Error('Lockfile tidak valid.');
 const root=lock.packages[''];
 if(!root||typeof root.name!=='string'||typeof root.version!=='string'||typeof root.license!=='string')throw Error('Metadata root belum lengkap.');
 const entries=Object.keys(lock.packages).filter(p=>p!=='').sort().map(path=>{
  const e=lock.packages[path];
  if(!/^node_modules\/(?:[A-Za-z0-9@._-]+\/)*[A-Za-z0-9@._-]+$/.test(path)||path.split('/').some(p=>p==='.'||p==='..')||!e||typeof e.version!=='string'||!/^[0-9A-Za-z.+-]{1,80}$/.test(e.version))throw Error('Metadata dependency tidak valid.');
  const license=typeof e.license==='string'&&e.license.trim()&&e.license.length<=200?e.license:unknown;
  return {path,version:e.version,license,dev:e.dev===true,optional:e.optional===true};
 });
 const counts=Object.create(null);for(const entry of entries)counts[entry.license]=(Object.hasOwn(counts,entry.license)?counts[entry.license]:0)+1;
 return {schema:1,kind:'lockfile-license-metadata-review',product:root.name,sourceVersion:root.version,rootLicense:root.license,entryCount:entries.length,
  licenseCounts:Object.fromEntries(Object.entries(counts).sort(([a],[b])=>a<b?-1:a>b?1:0)),
  reviewFlags:{unknown:entries.filter(e=>e.license===unknown).length,mentionsLGPL:entries.filter(e=>/LGPL/i.test(e.license)).length,manualReviewRequired:true,commercialClearance:false},
  entries};
}
export function verifyLicenseInventory(lock,reported){
 const actual=licenseInventory(lock);
 if(!isDeepStrictEqual(actual,reported))throw Error('Inventaris lisensi berbeda dari lockfile; review ulang.');
 return actual;
}
export function runLicenseInventory(args,root=defaultRoot,out=console.log){
 if(!(args.length===1&&['--preview','--check'].includes(args[0])))throw Error('Gunakan --preview atau --check.');
 const lock=JSON.parse(readFileSync(resolve(root,'package-lock.json'),'utf8'));
 const result=args[0]==='--preview'?licenseInventory(lock):verifyLicenseInventory(lock,JSON.parse(readFileSync(resolve(root,'docs/CLIENT-DEPENDENCY-INVENTORY.json'),'utf8')));
 out(JSON.stringify(args[0]==='--preview'?result:{status:'metadata-match-review-only',entryCount:result.entryCount,licenseCounts:result.licenseCounts,reviewFlags:result.reviewFlags},null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{runLicenseInventory(process.argv.slice(2))}catch{console.error('Inventaris lisensi gagal. Periksa metadata dan lockfile; izin distribusi tidak disetujui otomatis.');process.exitCode=1}
}
