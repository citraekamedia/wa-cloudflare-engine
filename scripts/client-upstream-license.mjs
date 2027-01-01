// Offline source-license evidence review. GitHub upstream tags/blobs were fetched
// explicitly during audit; local checks prove evidence bytes, not tarball equivalence.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {licenseInventory} from './client-license-inventory.mjs';
export const UPSTREAM_PATH='docs/CLIENT-UPSTREAM-LICENSE-EVIDENCE.json',NATIVE_SBOM_PATH='docs/CLIENT-NATIVE-SBOM.cdx.json',UPSTREAM_INDEX_PATH='docs/CLIENT-UPSTREAM-NOTICES.md';
export const STAGE8_GAPS=Object.freeze(["node_modules/@cloudflare/kv-asset-handler","node_modules/@cloudflare/unenv-preset","node_modules/@cloudflare/workerd-linux-64","node_modules/@cloudflare/workers-types","node_modules/@cloudflare/workers-utils","node_modules/@esbuild/linux-x64","node_modules/@img/sharp-libvips-linux-x64","node_modules/miniflare","node_modules/miniflare/node_modules/@cloudflare/workers-types","node_modules/workerd","node_modules/wrangler","node_modules/wrangler/node_modules/@cloudflare/workers-types"]);
const rootDefault=fileURLToPath(new URL('../',import.meta.url)),hash=b=>createHash('sha256').update(b).digest('hex'),gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v);
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&isDeepStrictEqual(Object.keys(o).sort(),[...k].sort());
const fail=()=>{throw Error('Upstream license evidence incomplete or inconsistent');};
const sourcePath=p=>typeof p==='string'&&p.length<=220&&p.split('/').every(x=>/^[A-Za-z0-9@._+-]+$/.test(x)&&x!=='.'&&x!=='..');
const docPath=p=>typeof p==='string'&&/^docs\/UPSTREAM-[A-Z0-9.-]+\.txt$/.test(p);
const src=(s,repo,tag)=>exact(s,['repo','tag','commit'])&&s.repo===repo&&s.tag===tag&&hex(s.commit,40);
const matching=(a,b)=>isDeepStrictEqual(a,b);
const refKeys=['path','blob','bytes','sha256'];
function checkedRef(r){if(!exact(r,refKeys)||!sourcePath(r.path)||!hex(r.blob,40)||!hex(r.sha256,64)||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>1024*1024)fail();return r}
function checkedBytes(b,r){if(!Buffer.isBuffer(b)||b.length!==r.bytes||hash(b)!==r.sha256||gitBlob(b)!==r.blob||b.includes(0))fail();return b}
function decoded(r){if(!exact(r,[...refKeys,'base64']))fail();const {base64,...ref}=r;checkedRef(ref);if(typeof base64!=='string'||base64.length!==Math.ceil(ref.bytes/3)*4)fail();const b=Buffer.from(base64,'base64');if(b.toString('base64')!==base64)fail();return checkedBytes(b,r)}
const pkgName=p=>p.split('/node_modules/').at(-1).replace(/^node_modules\//,'');
function expectedSource(name,version){
 if(name==='wrangler'||name==='miniflare'||['@cloudflare/kv-asset-handler','@cloudflare/unenv-preset','@cloudflare/workers-utils'].includes(name)){
  const dir=name.split('/').at(-1);return {repo:'cloudflare/workers-sdk',tag:name+'@'+version,path:'packages/'+dir+'/package.json',mode:'exact-manifest-version',texts:dir==='unenv-preset'?['packages/unenv-preset/LICENSE-MIT','packages/unenv-preset/LICENSE-APACHE']:['LICENSE-MIT','LICENSE-APACHE']};
 }
 if(name==='workerd'||name==='@cloudflare/workerd-linux-64'||name==='@cloudflare/workers-types'){
  const types=name==='@cloudflare/workers-types',tag='v'+(types?'1.'+version.split('.').slice(1).join('.'):version);return {repo:'cloudflare/workerd',tag,path:'npm/'+name.split('/').at(-1)+'/package.json',mode:'published-release-version',texts:['LICENSE']};
 }
 if(name==='@esbuild/linux-x64')return {repo:'evanw/esbuild',tag:'v'+version,path:'npm/'+name+'/package.json',mode:'exact-manifest-version',texts:['LICENSE.md','internal/xxhash/LICENSE.txt']};
 if(name.startsWith('@img/sharp-libvips-'))return {repo:'lovell/sharp-libvips',tag:'v'+version,path:'npm/'+name.replace('@img/sharp-libvips-','')+'/package.json',mode:'exact-manifest-version',texts:['LICENSE','THIRD-PARTY-NOTICES.md']};
 if(/^@img\/sharp-(?:wasm32|win32-(?:arm64|ia32|x64))$/.test(name))return {repo:'lovell/sharp',tag:'v'+version,path:'npm/'+name.replace('@img/sharp-','')+'/package.json',mode:'exact-manifest-version',texts:['LICENSE']};
 fail();
}
function checkedRelease(r,s,major){
 if(!r||!exact(r,['source','date','versionScript','workflow'])||!matching(r.source,s))fail();
 const date=decoded(r.date).toString('utf8').trim(),script=decoded(r.versionScript).toString('utf8');checkedRef(r.workflow);
 if(r.date.path!=='src/workerd/io/release-version.txt'||r.workflow.path!=='.github/workflows/release.yml'||r.versionScript.path!=='npm/scripts/'+(major===5?'build-types-package.mjs':'bump-version.mjs')||!script.includes('process.env.WORKERD_VERSION')||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!s.tag.startsWith('v1.'+date.replaceAll('-','')+'.'))fail();
 return major+s.tag.slice(2);
}
export function auditUpstream(files){
 const get=p=>{const b=files.get(p);if(!Buffer.isBuffer(b)||!b.length)fail();return b};
 const lockBytes=get('package-lock.json'),lock=JSON.parse(lockBytes),inv=licenseInventory(lock),raw=get(UPSTREAM_PATH),d=JSON.parse(raw);
 if(!exact(d,['schema','kind','lockSha256','stage8GapPaths','entries','manifests','legalFiles','releaseMappings','nativeReferences','libvipsVersions','commercialClearance','sourceTarballAttested','completeNativeNotices'])||d.schema!==1||d.kind!=='upstream-source-license-remediation'||d.lockSha256!==hash(lockBytes)||!matching(d.stage8GapPaths,STAGE8_GAPS)||d.commercialClearance!==false||d.sourceTarballAttested!==false||d.completeNativeNotices!==false||![d.entries,d.manifests,d.legalFiles,d.releaseMappings,d.nativeReferences].every(Array.isArray))fail();
 const targets=[...new Set([...STAGE8_GAPS,...inv.entries.filter(e=>/LGPL/i.test(e.license)).map(e=>e.path)])].sort();
 if(!matching(d.entries.map(e=>e.path),targets))fail();
 const legal=new Map(),manifest=new Map(),usedLegal=new Set(),usedManifests=new Set();
 for(const r of d.legalFiles){
  if(!exact(r,['file','blob','bytes','sha256'])||!docPath(r.file)||legal.has(r.blob)||[...legal.values()].some(x=>x.file===r.file))fail();
  checkedBytes(get(r.file),r);legal.set(r.blob,r);
 }
 for(const r of d.manifests){if(manifest.has(r.blob))fail();manifest.set(r.blob,{r,pkg:JSON.parse(decoded(r))});}
 const legalRef=r=>{checkedRef(r);const v=legal.get(r.blob);if(!v||r.bytes!==v.bytes||r.sha256!==v.sha256)fail();usedLegal.add(r.blob);return v.file;};
 const rows=[];
 for(const e of d.entries){
  const p=lock.packages[e.path],name=pkgName(e.path),ex=expectedSource(name,p.version),m=manifest.get(e.manifestBlob);
  if(!exact(e,['path','name','version','license','dev','optional','stage8Gap','lgpl','source','manifestBlob','versionMode','legalTexts'])||e.name!==name||e.version!==p.version||e.license!==p.license||e.dev!==(p.dev===true)||e.optional!==(p.optional===true)||e.stage8Gap!==STAGE8_GAPS.includes(e.path)||e.lgpl!==/LGPL/i.test(p.license)||!src(e.source,ex.repo,ex.tag)||e.versionMode!==ex.mode||!m||m.r.path!==ex.path||m.pkg.name!==name||m.pkg.license!==e.license||!Array.isArray(e.legalTexts)||!matching(e.legalTexts.map(r=>r.path),ex.texts))fail();
  if(ex.mode==='exact-manifest-version'){if(m.pkg.version!==e.version)fail();}
  else{const release=d.releaseMappings.find(r=>matching(r.source,e.source)&&r.versionScript.path==='npm/scripts/'+(name==='@cloudflare/workers-types'?'build-types-package.mjs':'bump-version.mjs'));if(checkedRelease(release,e.source,name==='@cloudflare/workers-types'?5:1)!==e.version)fail();}
  usedManifests.add(e.manifestBlob);const docs=e.legalTexts.map(legalRef);
  rows.push({path:e.path,version:e.version,license:e.license,stage8Gap:e.stage8Gap,lgpl:e.lgpl,source:e.source,manifestPath:ex.path,versionMode:e.versionMode,docs});
 }
 if(d.releaseMappings.length!==3||usedManifests.size!==manifest.size)fail();
 const refs=[['lovell/sharp-libvips','v1.3.4','THIRD-PARTY-NOTICES.md'],['libvips/libvips','v8.18.7','LICENSE'],['spdx/license-list-data','v3.26.0','text/LGPL-3.0-or-later.txt'],['spdx/license-list-data','v3.26.0','text/GPL-3.0-only.txt']];
 if(d.nativeReferences.length!==refs.length)fail();
 d.nativeReferences.forEach((r,i)=>{const [repo,tag,p]=refs[i];if(!exact(r,['source','text','purpose'])||!src(r.source,repo,tag)||r.text.path!==p||r.purpose!=='native upstream/standard legal reference; not all binary components or proof of compliance')fail();legalRef(r.text);});
 if(usedLegal.size!==legal.size)fail();
 const v=d.libvipsVersions;if(!exact(v,['source','file'])||!src(v.source,'lovell/sharp-libvips','v1.3.4')||v.file.path!=='versions.properties'||!matching(v.source,d.nativeReferences[0].source))fail();
 const versions=decoded(v.file).toString('utf8').trim().split('\n').map(line=>{const m=/^VERSION_([A-Z0-9_]+)=([A-Za-z0-9._+-]+)$/.exec(line);if(!m)fail();return {name:m[1].toLowerCase(),version:m[2]};});
 if(new Set(versions.map(x=>x.name)).size!==versions.length||!versions.some(x=>x.name==='vips'&&x.version==='8.18.7'))fail();
 return {rows,versions,upstreamEvidenceSha256:hash(raw),stage8GapsSourceMapped:rows.filter(e=>e.stage8Gap).length,lgplSourceMapped:rows.filter(e=>e.lgpl).length,legalFileCount:legal.size,commercialClearance:false,sourceTarballAttested:false,completeNativeNotices:false};
}
function rustNoticeRows(bytes){
 const s=bytes.toString('utf8'),rows=[];let started=false;
 for(const line of s.split(/\r?\n/)){
  if(line==='| Crate | Version | License |'){started=true;continue}if(!started)continue;if(line.startsWith('|---'))continue;if(!line.startsWith('|'))break;
  const a=/^\| ([A-Za-z0-9_-]+) \| ([A-Za-z0-9.+-]+) \| ([^|\r\n]+) \|$/.exec(line);if(!a)fail();rows.push({name:a[1],version:a[2],license:a[3]});
 }
 if(!rows.length||new Set(rows.map(r=>r.name+'@'+r.version)).size!==rows.length)fail();return rows;
}
export function buildNativeMetadata(files){
 const audit=auditUpstream(files),core=files.get('docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md'),rust=rustNoticeRows(core),prop=(name,value)=>({name:'wa-cloudflare:'+name,value:String(value)});
 const c=[...rust.map(r=>({type:'library','bom-ref':'rust-notice:'+r.name+'@'+r.version,name:r.name,version:r.version,purl:'pkg:cargo/'+r.name+'@'+r.version,licenses:[{license:{name:r.license}}],properties:[prop('evidence','Baileys core supplier notice; not independent binary composition')]})),...audit.versions.map(r=>({type:'library','bom-ref':'sharp-build-recipe:'+r.name+'@'+r.version,name:r.name,version:r.version,properties:[prop('evidence','sharp-libvips v1.3.4 source recipe; not verified in binaries')]}))];
 const native={bomFormat:'CycloneDX',specVersion:'1.6',version:1,metadata:{component:{type:'application','bom-ref':'native-review',name:'wa-cloudflare-engine-native-review',version:JSON.parse(files.get('package-lock.json')).version},properties:[prop('scope','supplier Rust notices and sharp-libvips recipe; incomplete, not actual build or all platform attestation'),prop('upstreamEvidenceSha256',audit.upstreamEvidenceSha256),prop('baileysCoreNoticesSha256',hash(core))]},components:c,compositions:[{aggregate:'incomplete',assemblies:['native-review']}]};
 const text=['# Upstream license remediation — source evidence index','','12 stage 8 installed-location gaps mapped to exact release source; 14 LGPL-declared optional lock entries mapped. Source license/notice texts are preserved byte-for-byte. Mapping is not proof of registry binary equivalence, full attribution, LGPL compliance or underlying distribution rights.','', '| Package path | Declared license | Immutable source manifest (version mapping) | Legal text files |','|---|---|---|---|',...audit.rows.map(r=>'| '+r.path+'@'+r.version+' | '+r.license+' | https://github.com/'+r.source.repo+'/blob/'+r.source.commit+'/'+r.manifestPath+' ('+r.versionMode+') | '+r.docs.map(p=>'['+p.slice(5)+']('+p.slice(5)+')').join(', ')+' |'),'','Native references: exact sharp-libvips third-party notices, upstream libvips LGPL-2.1 text and SPDX GPL/LGPL v3 reference texts. These are not all license texts for every bundled native library. Review source/relinking and actual binary contents before distribution.',''].join('\n');
 return {audit,native:Buffer.from(JSON.stringify(native)+'\n'),index:Buffer.from(text),rustEntries:rust.length,recipeEntries:audit.versions.length};
}
export function upstreamFilePaths(d){if(!Array.isArray(d.legalFiles)||d.legalFiles.some(r=>!docPath(r.file)))fail();return [UPSTREAM_PATH,'package-lock.json','docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md',...d.legalFiles.map(x=>x.file)];}
export function verifyUpstreamMetadata(files){
 const a=buildNativeMetadata(files);if(!files.get(NATIVE_SBOM_PATH)?.equals(a.native)||!files.get(UPSTREAM_INDEX_PATH)?.equals(a.index))fail();
 const {rows,versions,...summary}=a.audit;
 return {...summary,nativeSbomSha256:hash(a.native),upstreamNoticesSha256:hash(a.index),rustNoticeEntries:a.rustEntries,nativeRecipeEntries:a.recipeEntries};
}
export function runUpstream(args,root=rootDefault,out=console.log){
 const d=JSON.parse(readFileSync(resolve(root,UPSTREAM_PATH))),files=new Map(upstreamFilePaths(d).map(p=>[p,readFileSync(resolve(root,p))]));
 if(args.length===1&&args[0]==='--generate'){const a=buildNativeMetadata(files);writeFileSync(resolve(root,NATIVE_SBOM_PATH),a.native);writeFileSync(resolve(root,UPSTREAM_INDEX_PATH),a.index);}
 else if(args.length!==1||args[0]!=='--check')fail();
 for(const p of [NATIVE_SBOM_PATH,UPSTREAM_INDEX_PATH])files.set(p,readFileSync(resolve(root,p)));
 const result=verifyUpstreamMetadata(files);out(JSON.stringify(result,null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{runUpstream(process.argv.slice(2))}catch{console.error('Upstream license/native SBOM verification failed.');process.exitCode=1}}
