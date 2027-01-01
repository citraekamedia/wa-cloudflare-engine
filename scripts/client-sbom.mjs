// Deterministic npm lock inventory; explicitly incomplete for native/embedded components.
// No network or dependency installation. Full notices must be reviewed separately.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {licenseInventory} from './client-license-inventory.mjs';
export const SBOM_PATH='docs/CLIENT-SBOM.cdx.json',NOTICES_PATH='docs/THIRD-PARTY-NOTICES.md';
const rootDefault=fileURLToPath(new URL('../',import.meta.url));
export const sha256=b=>createHash('sha256').update(b).digest('hex');
export const jsonBytes=v=>Buffer.from(JSON.stringify(v,null,2)+'\n');
export function packageName(path){
 const name=path.split('/node_modules/').at(-1).replace(/^node_modules\//,'');
 if(!/^(?:@[a-zA-Z0-9._-]+\/)?[a-zA-Z0-9._-]+$/.test(name))throw Error('Invalid npm name');
 return name;
}
export function buildCommercialMetadata(lockBytes,baileysLicense,baileysCoreNotices){
 const lock=JSON.parse(lockBytes),inventory=licenseInventory(lock);
 const prop=(name,value)=>({name:'wa-cloudflare:'+name,value:String(value)});
 const rootRef='root:'+inventory.product;
 const components=inventory.entries.map(e=>{
  const p=lock.packages[e.path],name=packageName(e.path),m=/^sha512-([A-Za-z0-9+/]{86}==)$/.exec(p.integrity??'');
  if(!m)throw Error('Expected pinned SHA-512 tarball integrity');
  const b64=Buffer.from(m[1],'base64');if(b64.length!==64||b64.toString('base64')!==m[1])throw Error('Invalid SRI');
  return {type:'library','bom-ref':'npm-path:'+e.path,name,version:e.version,
   purl:'pkg:npm/'+name.split('/').map(encodeURIComponent).join('/')+'@'+encodeURIComponent(e.version),
   hashes:[{alg:'SHA-512',content:b64.toString('hex')}],
   ...(e.license==='UNKNOWN'?{}:{licenses:[{license:{name:e.license}}]}),
   properties:[prop('lockPath',e.path),prop('dev',e.dev),prop('optional',e.optional),prop('hashMeaning','npm tarball integrity, not installed file hash'),prop('declaredLicense',e.license)]};
 });
 const sbom={bomFormat:'CycloneDX',specVersion:'1.6',version:1,
 metadata:{component:{type:'application','bom-ref':rootRef,name:inventory.product,version:inventory.sourceVersion,licenses:[{license:{name:inventory.rootLicense}}]},
 properties:[prop('scope','npm lockfile v3 all entries; not a runtime/bundle or native SBOM'),prop('lockSha256',sha256(lockBytes)),prop('baileysLicenseSha256',sha256(baileysLicense)),prop('baileysCoreNoticesSha256',sha256(baileysCoreNotices)),prop('commercialClearance',false)]},
 components,compositions:[{aggregate:'incomplete',assemblies:[rootRef]}]};
 const safe=v=>String(v).replaceAll('|','\\|').replace(/[\r\n]/g,' ');
 const rows=inventory.entries.map(e=>'| '+[e.path,e.version,e.license,e.dev?'dev':'non-dev',e.optional?'yes':'no',/LGPL|UNKNOWN/i.test(e.license)?'manual priority':'review'].map(safe).join(' | ')+' |');
 const notices=['# Third-Party Notices — draft review index','','Generated deterministically from package-lock.json; declared metadata only, not complete attribution or permission to sell.',
 'Root project: '+safe(inventory.rootLicense)+'. No root distribution grant is inferred. Preserve upstream license/copyright/notice texts.',
 'Bundled/native code and actual installed licenses require separate review. See BAILEYS-LICENSE.txt and BAILEYS-CORE-THIRD-PARTY-LICENSES.md (embedded components not enumerated by npm lock).',
 'Actual installed license/notice/copyright texts: collect locally with client:notices; review missing files, uninstalled platform variants, embedded/native code, modified source, and all applicable license obligations. Do not publish a review index as complete notices.',
 '', 'Lock SHA-256: '+sha256(lockBytes),'Baileys LICENSE SHA-256: '+sha256(baileysLicense),'Baileys core notices SHA-256: '+sha256(baileysCoreNotices),'',
 'Entries: '+inventory.entryCount+'; unknown: '+inventory.reviewFlags.unknown+'; mentioning LGPL: '+inventory.reviewFlags.mentionsLGPL+'.',
 '', '| Dependency path | Version | Declared license | Group | Optional | Review |','|---|---|---|---|---|---|',...rows,''].join('\n');
 return {sbom:Buffer.from(JSON.stringify(sbom)+"\n"),notices:Buffer.from(notices),inventory};
}
export function verifyCommercialMetadata(files){
 const get=p=>{const b=files.get(p);if(!Buffer.isBuffer(b)||!b.length)throw Error('Missing commercial metadata: '+p);return b};
 const a=buildCommercialMetadata(get('package-lock.json'),get('docs/BAILEYS-LICENSE.txt'),get('docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md'));
 if(!get(SBOM_PATH).equals(a.sbom)||!get(NOTICES_PATH).equals(a.notices))throw Error('SBOM or notices index differs from exact lock/source');
 return {sbomSha256:sha256(a.sbom),noticesIndexSha256:sha256(a.notices),lockSha256:sha256(get('package-lock.json')),sbomEntries:a.inventory.entryCount,sbomCompleteness:'incomplete-npm-lockfile-only'};
}
export function runSbom(args,root=rootDefault,out=console.log){
 const paths=['package-lock.json','docs/BAILEYS-LICENSE.txt','docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md'];
 const files=new Map(paths.map(p=>[p,readFileSync(resolve(root,p))]));
 if(args.length===1&&args[0]==='--generate'){
  const m=buildCommercialMetadata(...paths.map(p=>files.get(p)));writeFileSync(resolve(root,SBOM_PATH),m.sbom);writeFileSync(resolve(root,NOTICES_PATH),m.notices);
 }else if(args.length!==1||args[0]!=='--check')throw Error('Use --generate or --check');
 for(const p of [SBOM_PATH,NOTICES_PATH])files.set(p,readFileSync(resolve(root,p)));
 const result=verifyCommercialMetadata(files);out(JSON.stringify({...result,commercialClearance:false},null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{runSbom(process.argv.slice(2))}catch(e){console.error('SBOM/notice index verification failed.');process.exitCode=1}
}
