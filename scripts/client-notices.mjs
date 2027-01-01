// Collect exact installed third-party legal text bytes, not arbitrary package contents.
// Output is platform-specific review evidence, not a complete notice/rights attestation.
import {lstatSync,realpathSync,readdirSync,openSync,readSync,fstatSync,closeSync,constants,writeFileSync} from 'node:fs';
import {resolve,isAbsolute,relative,sep,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {licenseInventory} from './client-license-inventory.mjs';
import {sha256,jsonBytes,packageName} from './client-sbom.mjs';
const defaultRoot=fileURLToPath(new URL('../',import.meta.url));
export const MAX_NOTICE_REPORT=32*1024*1024;
const MAX_FILE=4*1024*1024,MAX_FILES=512;
const fail=()=>{throw Error('Notice evidence invalid or unsafe');};
const safePart=s=>/^[A-Za-z0-9_.+ -]{1,150}$/.test(s)&&s!=='.'&&s!=='..'&&!s.endsWith('.');
const legalName=s=>/^(?:licen[cs]es?|copying|copyright|notices?|third[-_ ]party[-_ ](?:licen[cs]es?|notices?))(?:[._ -].*)?$/i.test(s)&&safePart(s);
const legalPath=p=>typeof p==='string'&&p.length<=200&&p.split('/').every(safePart)&&(p.includes('/')?/^(?:licen[cs]es?|notices?|third[-_ ]party[-_ ]licen[cs]es?)\//i.test(p):legalName(p));
const exact=(a,keys)=>a&&typeof a==='object'&&!Array.isArray(a)&&isDeepStrictEqual(Object.keys(a).sort(),[...keys].sort());
function validPrivatePath(path,root){
 if(typeof path!=='string'||!isAbsolute(path)||resolve(path)!==path)fail();
 const rel=relative(realpathSync(root),path);
 if(!rel||!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep))fail();
 if(realpathSync(dirname(path))!==dirname(path))fail();
 return path;
}
export function writePrivateReviewFile(path,root,bytes){validPrivatePath(path,root);writeFileSync(path,bytes,{flag:'wx',mode:0o600});}
export function readRegularFile(path,max,{privateKey=false}={}){
 const s=lstatSync(path);
 if(realpathSync(path)!==path||!s.isFile()||s.nlink!==1||s.size<1||s.size>max||(privateKey&&process.platform!=='win32'&&(s.mode&0o077)!==0))fail();
 const fd=openSync(path,constants.O_RDONLY|constants.O_NONBLOCK|(constants.O_NOFOLLOW??0));
 try{
  const b=fstatSync(fd);if(!b.isFile()||b.nlink!==1||b.ino!==s.ino||b.dev!==s.dev||b.size!==s.size||(privateKey&&process.platform!=='win32'&&(b.mode&0o077)!==0))fail();
  const bytes=Buffer.alloc(b.size);let pos=0;while(pos<bytes.length){const n=readSync(fd,bytes,pos,bytes.length-pos,null);if(n<=0)fail();pos+=n;}
  const one=Buffer.alloc(1),e=fstatSync(fd);if(readSync(fd,one,0,1,null)!==0||e.size!==b.size||e.mtimeMs!==b.mtimeMs||e.ctimeMs!==b.ctimeMs)fail();
  return bytes;
 }finally{closeSync(fd);}
}
export function readPrivateReviewFile(path,root,max,opts){return readRegularFile(validPrivatePath(path,root),max,opts);}
function stableLicense(p){return typeof p.license==='string'&&p.license.length<=200?p.license:'UNKNOWN'}
function entryBase(e){return {path:e.path,name:packageName(e.path),version:e.version,declaredLicense:e.license,optional:e.optional,dev:e.dev}}
function summary(entries){return {installed:entries.filter(e=>e.status==='installed').length,notInstalledOptional:entries.filter(e=>e.status==='not-installed-optional').length,missingRequired:entries.filter(e=>e.status==='missing-required').length,metadataMismatches:entries.filter(e=>e.status==='installed'&&e.installedLicense!==e.declaredLicense).length,missingLegalText:entries.filter(e=>e.status==='installed'&&!e.files.length).length,textFiles:entries.reduce((n,e)=>n+e.files.length,0)}}
export function collectNotices(root,lockBytes){
 root=realpathSync(root);const inv=licenseInventory(JSON.parse(lockBytes));let total=0,count=0;
 const entries=inv.entries.map(e=>{
  const base=entryBase(e),dir=resolve(root,e.path);let st;
  try{st=lstatSync(dir)}catch(err){if(err.code!=='ENOENT')throw err;return {...base,status:e.optional?'not-installed-optional':'missing-required',installedLicense:null,files:[]}}
  if(!st.isDirectory()||realpathSync(dir)!==dir)fail();
  const p=JSON.parse(readRegularFile(resolve(dir,'package.json'),MAX_FILE));if(p.name!==base.name||p.version!==e.version)fail();
  const files=[];
  const walk=(folder,depth=0,prefix='')=>{
   if(depth>3)fail();
   for(const n of readdirSync(folder).sort()){
    if(!prefix&&!legalName(n))continue;
    if(!safePart(n))fail();
    const file=resolve(folder,n),relativePath=prefix+n,s=lstatSync(file);
    if(s.isDirectory()){
     if(!prefix&&!/^(?:licen[cs]es?|notices?|third[-_ ]party[-_ ]licen[cs]es?)$/i.test(n))continue;
     if(realpathSync(file)!==file)fail();walk(file,depth+1,relativePath+'/');continue;
    }
    if(!legalPath(relativePath)||!s.isFile()||++count>MAX_FILES)fail();
    const bytes=readRegularFile(file,MAX_FILE);total+=bytes.length;if(total>20*1024*1024||bytes.includes(0))fail();
    files.push({path:relativePath,bytes:bytes.length,sha256:sha256(bytes),base64:bytes.toString('base64')});
   }
  };
  walk(dir);files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  return {...base,status:'installed',installedLicense:stableLicense(p),files};
 });
 const report={schema:1,kind:'installed-legal-text-review',lockSha256:sha256(lockBytes),sourceVersion:inv.sourceVersion,scope:'one-platform-installed-packages-only',summary:summary(entries),entries,commercialClearance:false};
 verifyNoticeReport(jsonBytes(report),lockBytes);return report;
}
export function verifyNoticeReport(bytes,lockBytes){
 if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>MAX_NOTICE_REPORT)fail();
 const r=JSON.parse(bytes),inv=licenseInventory(JSON.parse(lockBytes));
 if(!exact(r,['schema','kind','lockSha256','sourceVersion','scope','summary','entries','commercialClearance'])||r.schema!==1||r.kind!=='installed-legal-text-review'||r.lockSha256!==sha256(lockBytes)||r.sourceVersion!==inv.sourceVersion||r.scope!=='one-platform-installed-packages-only'||r.commercialClearance!==false||!Array.isArray(r.entries)||r.entries.length!==inv.entries.length||!bytes.equals(jsonBytes(r)))fail();
 let count=0,total=0;
 r.entries.forEach((e,i)=>{
  const base=entryBase(inv.entries[i]);
  if(!exact(e,[...Object.keys(base),'status','installedLicense','files'])||Object.entries(base).some(([k,v])=>e[k]!==v)||!Array.isArray(e.files))fail();
  if(e.status==='installed'){if(typeof e.installedLicense!=='string'||e.installedLicense.length>200)fail();}
  else if(e.status!==(e.optional?'not-installed-optional':'missing-required')||e.installedLicense!==null||e.files.length)fail();
  let last='';
  for(const f of e.files){
   if(!exact(f,['path','bytes','sha256','base64'])||!legalPath(f.path)||f.path<=last||!Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>MAX_FILE||typeof f.base64!=='string'||f.base64.length!==Math.ceil(f.bytes/3)*4||++count>MAX_FILES)fail();
   last=f.path;const b=Buffer.from(f.base64,'base64');total+=b.length;
   if(b.length!==f.bytes||b.toString('base64')!==f.base64||sha256(b)!==f.sha256||total>20*1024*1024||b.includes(0))fail();
  }
 });
 if(!isDeepStrictEqual(r.summary,summary(r.entries)))fail();
 // Safe lockfile identifiers only; never log actual text bytes or local paths.
 const gaps={missingLegalText:r.entries.filter(e=>e.status==='installed'&&!e.files.length).map(e=>e.path),metadataMismatch:r.entries.filter(e=>e.status==='installed'&&e.installedLicense!==e.declaredLicense).map(e=>e.path),missingRequired:r.entries.filter(e=>e.status==='missing-required').map(e=>e.path)};
 return {noticeReportSha256:sha256(bytes),...r.summary,gaps,commercialClearance:false};
}
export function runNotices(args,root=defaultRoot,out=console.log){
 const lock=readRegularFile(resolve(root,'package-lock.json'),MAX_FILE);
 if(args.length!==2)fail();
 let result;
 if(args[0]==='--collect'){
  const bytes=jsonBytes(collectNotices(root,lock));result=verifyNoticeReport(bytes,lock);writePrivateReviewFile(args[1],root,bytes);
 }else if(args[0]==='--verify')result=verifyNoticeReport(readPrivateReviewFile(args[1],root,MAX_NOTICE_REPORT),lock);else fail();
 out(JSON.stringify({...result,reviewRequired:true},null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{runNotices(process.argv.slice(2))}catch{console.error('Notice collection/review failed. Use a clean install and external private review file.');process.exitCode=1}
}
