// Deterministic, bounded, STORE-only ZIP for a reviewed dedicated draft.
// No external dependencies, network, publishing, install, deploy or session access.
import {createHash} from 'node:crypto';
import {crc32} from 'node:zlib';
import {lstatSync,realpathSync,readFileSync,writeFileSync,openSync,closeSync,fstatSync,readSync,constants} from 'node:fs';
import {resolve,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {loadVerifiedClientPackage,verifyClientPackageContents,verifyClientPackage} from './client-package-verify.mjs';
import {prepareClientPackage,resolvePackageDestination,writeClientPackage} from './client-package.mjs';
import {validateMasterConfig} from './client-preflight.mjs';
import {verifyLicenseInventory} from './client-license-inventory.mjs';
import {verifyCommercialMetadata,SBOM_PATH,NOTICES_PATH} from './client-sbom.mjs';
import {verifyUpstreamMetadata,UPSTREAM_PATH,NATIVE_SBOM_PATH,UPSTREAM_INDEX_PATH} from './client-upstream-license.mjs';

const maxZip=36*1024*1024,maxEntry=16*1024*1024,maxCount=1001;
const manifestName='client-package-manifest.json',defaultRoot=fileURLToPath(new URL('../',import.meta.url));
const hash=b=>createHash('sha256').update(b).digest('hex');
const json=b=>JSON.parse(b.toString('utf8')),jsonBytes=v=>Buffer.from(JSON.stringify(v,null,2)+'\n');
const fail=()=>{throw Error('ZIP draft tidak valid atau tidak cocok dengan source yang ditinjau.');};
const docs=['docs/CLIENT-QUICKSTART.md','docs/CLIENT-ACCOUNT-REVIEW.md','docs/CLIENT-USER-GUIDE.md','docs/CLIENT-SUPPORT-SOP.md','docs/CLIENT-HANDOVER.md','docs/CLIENT-DISTRIBUTION.md','docs/CLIENT-DEPENDENCY-INVENTORY.json','docs/BAILEYS-LICENSE.txt','docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md','docs/CLIENT-FINAL-REVIEW.md','docs/CLIENT-COMMERCIAL-HARDENING.md','docs/CLIENT-COMMERCIAL-LICENSE.md','docs/CLIENT-LICENSE-READINESS.md',SBOM_PATH,NOTICES_PATH,UPSTREAM_PATH,NATIVE_SBOM_PATH,UPSTREAM_INDEX_PATH];
function validateName(name){
 if(typeof name!=='string'||name.length>240||!(name===manifestName||/^source\/(?:[a-zA-Z0-9._-]+\/)*[a-zA-Z0-9._-]+$/.test(name))||name.split('/').some(s=>s==='.'||s==='..'||s.endsWith('.')||/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(s)))fail();
}
function verifyDistribution(manifest,files){
 const result=verifyClientPackageContents(manifest,files);
 if(docs.some(p=>!files.has(p)||!files.get(p).length))fail();
 const licenses=verifyLicenseInventory(json(files.get('package-lock.json')),json(files.get('docs/CLIENT-DEPENDENCY-INVENTORY.json')));
 return {...result,...verifyCommercialMetadata(files),...verifyUpstreamMetadata(files),dependencyEntries:licenses.entryCount,licenseReviewFlags:licenses.reviewFlags};
}
function checkedEntries(entries){
 if(!(entries instanceof Map)||entries.size<2||entries.size>maxCount)fail();
 const names=[...entries.keys()].sort(),lower=new Set();
 let total=0;
 for(const name of names){
  validateName(name);
  if(lower.has(name.toLowerCase()))fail();lower.add(name.toLowerCase());
  const b=entries.get(name);
  if(!Buffer.isBuffer(b)||b.length>(name===manifestName?1024*1024:maxEntry))fail();
  total+=b.length;if(total>33*1024*1024)fail();
 }
 return names;
}
// Standard ZIP32 local entries and central directory; no ZIP64, compression,
// encryption, descriptors, timestamps from disk, extra fields or comments.
export function encodeReviewZip(entries){
 const names=checkedEntries(entries),local=[],central=[];let offset=0,centralSize=0;
 for(const name of names){
  const filename=Buffer.from(name,'ascii'),data=entries.get(name),crc=crc32(data),h=Buffer.alloc(30),c=Buffer.alloc(46);
  h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(0x800,6);h.writeUInt16LE(0x21,12);
  h.writeUInt32LE(crc,14);h.writeUInt32LE(data.length,18);h.writeUInt32LE(data.length,22);h.writeUInt16LE(filename.length,26);
  c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(0x0314,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(0x21,14);
  c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(filename.length,28);
  c.writeUInt32LE((0o100600<<16)>>>0,38);c.writeUInt32LE(offset,42);
  local.push(h,filename,data);central.push(c,filename);offset+=h.length+filename.length+data.length;centralSize+=c.length+filename.length;
 }
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(names.length,8);end.writeUInt16LE(names.length,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16);
 if(offset+centralSize+end.length>maxZip)fail();
 return Buffer.concat([...local,...central,end]);
}
export function decodeReviewZip(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length<22||bytes.length>maxZip)fail();
 const entries=new Map();let pos=0,total=0;
 while(pos+4<=bytes.length&&bytes.readUInt32LE(pos)===0x04034b50){
  if(entries.size>=maxCount||pos+30>bytes.length)fail();
  const flags=bytes.readUInt16LE(pos+6),method=bytes.readUInt16LE(pos+8),crc=bytes.readUInt32LE(pos+14),packed=bytes.readUInt32LE(pos+18),size=bytes.readUInt32LE(pos+22);
  const n=bytes.readUInt16LE(pos+26),extra=bytes.readUInt16LE(pos+28),start=pos+30+n;
  if(flags!==0x800||method!==0||packed!==size||size>maxEntry||extra!==0||n<1||n>240||start+size>bytes.length)fail();
  const raw=bytes.subarray(pos+30,start),name=raw.toString('ascii');validateName(name);
  if(!raw.equals(Buffer.from(name,'ascii'))||entries.has(name))fail();
  const data=bytes.subarray(start,start+size);total+=size;
  if(total>33*1024*1024||crc32(data)!==crc)fail();
  entries.set(name,data);pos=start+size;
 }
 // Re-encoding checks the entire central directory, local metadata, ordering,
 // offsets and end-of-archive exactly, rejecting hidden extra/trailing bytes.
 if(!encodeReviewZip(entries).equals(bytes))fail();
 return entries;
}
function packageFromBytes(bytes,expected){
 if(expected!==undefined&&(!/^[a-f0-9]{64}$/.test(expected)||hash(bytes)!==expected))fail();
 const entries=decodeReviewZip(bytes),manifestBytes=entries.get(manifestName);
 if(!manifestBytes)fail();
 const manifest=json(manifestBytes);
 if(!manifestBytes.equals(jsonBytes(manifest)))fail();
 const files=new Map([...entries].filter(([name])=>name!==manifestName).map(([name,data])=>[name.slice('source/'.length),data]));
 const result=verifyDistribution(manifest,files);
 return {manifest,files,result:{...result,status:'zip-integrity-pass-review-only',archiveBytes:bytes.length,archiveSha256:hash(bytes),expectedDigestMatched:expected===undefined?null:true,sourceMatchedMaster:false,signatureVerified:false,canDeploy:false,canPublish:false}};
}
function readArchive(path){
 if(typeof path!=='string'||!isAbsolute(path)||!path.toLowerCase().endsWith('.zip'))fail();
 const p=resolve(path),stat=lstatSync(p);
 if(realpathSync(p)!==p||!stat.isFile()||stat.nlink!==1||stat.size>maxZip||stat.size<22)fail();
 const fd=openSync(p,constants.O_RDONLY|constants.O_NONBLOCK|(constants.O_NOFOLLOW??0));
 try{
  const before=fstatSync(fd);
  if(!before.isFile()||before.nlink!==1||before.size!==stat.size||before.dev!==stat.dev||before.ino!==stat.ino)fail();
  const b=Buffer.alloc(before.size);let pos=0;
  while(pos<b.length){const n=readSync(fd,b,pos,b.length-pos,null);if(n<=0)fail();pos+=n}
  const extra=Buffer.alloc(1);if(readSync(fd,extra,0,1,null)!==0)fail();
  const after=fstatSync(fd);if(after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)fail();
  return b;
 }finally{closeSync(fd)}
}
function masterRoot(root){
 root=realpathSync(root);validateMasterConfig(json(readFileSync(resolve(root,'wrangler.jsonc'))));return root;
}
export function createClientArchive(draft,destination,root=defaultRoot){
 root=masterRoot(root);
 if(!isAbsolute(draft)||!isAbsolute(destination)||!destination.toLowerCase().endsWith('.zip'))fail();
 resolvePackageDestination({root},draft);
 const input=loadVerifiedClientPackage(draft),manifest=input.manifest;
 verifyDistribution(manifest,input.files);
 // Require the EXACT current reviewed HEAD from which the dedicated draft was made.
 // Self-rehashed modifications cannot be laundered into a distribution draft.
 const c=json(input.files.get('wrangler.jsonc'));
 const original=prepareClientPackage({slug:c.name.slice('wa-client-'.length),branding:{name:c.vars.BRAND_NAME,owner:c.vars.BRAND_OWNER,mark:c.vars.BRAND_MARK}},root);
 if(!isDeepStrictEqual(original.manifest,manifest)||!input.manifestBytes.equals(jsonBytes(manifest)))fail();
 const entries=new Map([[manifestName,input.manifestBytes],...[...input.files].map(([name,b])=>['source/'+name,b])]);
 const bytes=encodeReviewZip(entries),checked=packageFromBytes(bytes);
 const target=resolvePackageDestination({root},destination);resolvePackageDestination({root:input.root},target);
 writeFileSync(target,bytes,{flag:'wx',mode:0o600});
 const published=packageFromBytes(readArchive(target),checked.result.archiveSha256);
 return {...published.result,status:'zip-draft-written-review-only',sourceMatchedMaster:true};
}
export function verifyClientArchive(path,expected){return packageFromBytes(readArchive(path),expected).result}
// Read-only exact ZIP contents for detached commercial signature verification.
export function readCommercialArchive(path,expected){
 const p=packageFromBytes(readArchive(path),expected);
 return {result:{...p.result,masterInventoryDigest:p.manifest.masterInventoryDigest,storageEpoch:p.manifest.storageEpoch},lockBytes:p.files.get('package-lock.json'),sourceMappedPaths:JSON.parse(p.files.get(UPSTREAM_PATH)).entries.map(e=>e.path)};
}
// Verify a candidate ZIP against the exact current master HEAD without writing anything.
export function matchClientArchiveToMaster(path,expected,root=defaultRoot){
 root=masterRoot(root);
 if(typeof expected!=='string')fail();
 const pkg=packageFromBytes(readArchive(path),expected),c=json(pkg.files.get('wrangler.jsonc'));
 const original=prepareClientPackage({slug:c.name.slice('wa-client-'.length),branding:{name:c.vars.BRAND_NAME,owner:c.vars.BRAND_OWNER,mark:c.vars.BRAND_MARK}},root);
 if(!isDeepStrictEqual(original.manifest,pkg.manifest))fail();
 return {...pkg.result,sourceMatchedMaster:true,masterInventoryDigest:pkg.manifest.masterInventoryDigest,storageEpoch:pkg.manifest.storageEpoch};
}
export function extractClientArchive(path,destination,expected,root=defaultRoot){
 root=masterRoot(root);
 if(typeof expected!=='string'||!isAbsolute(destination))fail();
 const pkg=packageFromBytes(readArchive(path),expected);
 const target=resolvePackageDestination({root},destination);
 writeClientPackage({root,files:pkg.files,manifest:pkg.manifest},target);
 const verified=verifyClientPackage(target);
 if(verified.inventoryDigest!==pkg.result.inventoryDigest)fail();
 return {...pkg.result,status:'zip-extracted-review-only'};
}
export function runClientArchive(args,root=defaultRoot,out=console.log){
 let result;
 if(args.length===3&&args[0]==='--create')result=createClientArchive(args[1],args[2],root);
 else if((args.length===2||args.length===3)&&args[0]==='--verify')result=verifyClientArchive(args[1],args[2]);
 else if(args.length===4&&args[0]==='--extract')result=extractClientArchive(args[1],args[2],args[3],root);
 else fail();
 out(JSON.stringify(result,null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{runClientArchive(process.argv.slice(2))}catch{console.error('Operasi ZIP gagal. Gunakan paket bersih, master tepercaya, path absolut dan folder/file baru. Tidak ada publikasi atau deployment.');process.exitCode=1}
}
