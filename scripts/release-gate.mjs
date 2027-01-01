// Read-only source distribution inventory and release gate. Executes only local Git
// queries; no network, package publishing, credentials, deployment or session operations.
import {readFileSync,lstatSync,realpathSync,readdirSync} from 'node:fs';
import {resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {isDeepStrictEqual} from 'node:util';
import {validateProjectConfig} from './client-preflight.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const FULL_SHA=/^[a-f0-9]{40}$/;
const exactVersion=/^\d+\.\d+\.\d+$/;
const safePath=p=>typeof p==='string'&&/^(?:[a-zA-Z0-9._-]+\/)*[a-zA-Z0-9._-]+$/.test(p)&&p.split('/').every(s=>s!=='.'&&s!=='..')&&!p.split('/').some(s=>['.git','node_modules','dist','.wrangler','.dev.vars','secrets.json'].includes(s)||s.startsWith('.env')||s.startsWith('.dev.vars.')&&s!=='.dev.vars.example'||/\.(?:pem|key|p12|tgz|zip|sqlite|db)$/i.test(s));
const reviewedScopes=p=>['.dev.vars.example','.gitignore','.node-version','README.md','package.json','package-lock.json','tsconfig.json','wrangler.jsonc','.github/workflows/commerce-ci.yml'].includes(p)||/^(?:src\/[a-zA-Z0-9_.-]+\.ts|scripts\/[a-zA-Z0-9_-]+\.(?:mjs|js|json)|tests\/[a-zA-Z0-9_.-]+\.(?:ts|mjs)|docs\/[a-zA-Z0-9_.-]+\.(?:md|txt|json))$/.test(p);
export function validateDistributionList(list){
 if(!Array.isArray(list)||list.length<1||new Set(list).size!==list.length||list.some(p=>!safePath(p)||!reviewedScopes(p))||!isDeepStrictEqual(list,[...list].sort()))throw Error('Inventory distribusi tidak valid.');
 return true;
}
export function validateTrackedInventory(list,stageOutput){
 validateDistributionList(list);
 const tracked=[];
 for(const line of stageOutput.split('\0').filter(Boolean)){
  const m=/^(100644) [a-f0-9]{40} 0\t(.+)$/.exec(line);
  if(!m||!safePath(m[2])||!reviewedScopes(m[2]))throw Error('File Git tidak reguler atau tidak diizinkan dalam distribusi.');
  tracked.push(m[2]);
 }
 if(!isDeepStrictEqual([...tracked].sort(),list))throw Error('Daftar file Git berbeda dari allowlist distribusi.');
 return true;
}
export function validateDependencyLock(pkg,lock,nodeVersion){
 if(pkg.name!=='wa-cloudflare-engine'||pkg.private!==true||pkg.license!=='UNLICENSED'||!exactVersion.test(pkg.version)||nodeVersion.trim()!=='24.24.0'||pkg.engines?.node!=='>=24 <25'||lock.lockfileVersion!==3||lock.name!==pkg.name||lock.version!==pkg.version||lock.packages?.['']?.version!==pkg.version)throw Error('Metadata paket/Node/lock tidak cocok.');
 const root=lock.packages[''];
 for(const field of ['dependencies','devDependencies']){
  if(!isDeepStrictEqual(root[field],pkg[field])||Object.values(pkg[field]).some(v=>!exactVersion.test(v)))throw Error('Dependency langsung wajib versi tepat dan cocok dengan lock.');
 }
 for(const [p,e] of Object.entries(lock.packages)){
  if(p==='')continue;
  if(!p.startsWith('node_modules/')||e.link||typeof e.version!=='string'||typeof e.resolved!=='string'||!e.resolved.startsWith('https://registry.npmjs.org/')||!e.resolved.endsWith('-'+e.version+'.tgz')||typeof e.integrity!=='string'||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(e.integrity))throw Error('Dependency lock tidak memiliki registry/integrity yang ditinjau.');
  const u=new URL(e.resolved);if(u.origin!=='https://registry.npmjs.org'||u.username||u.password||u.search||u.hash)throw Error('URL dependency tidak valid.');
 }
 if(pkg.scripts?.build!=='wrangler deploy --dry-run --outdir dist'||pkg.scripts?.patch!=='node scripts/patch.mjs'||pkg.scripts?.['test:runtime']!=='node scripts/test-release-runtime.mjs'||pkg.scripts?.test!=='npm run patch && node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs')throw Error('Perintah verifikasi berubah; review manual.');
 return true;
}
export function validateSecretExample(text){
 const entries=text.split(/\r?\n/).filter(line=>line.trim()&&!line.trim().startsWith('#'));
 if(!isDeepStrictEqual(entries,['API_TOKEN=','GEMINI_API_KEY=']))throw Error('Contoh secret hanya boleh memuat placeholder kosong.');
 return true;
}
export function releaseChecklist(commit,evidence=null){
 if(typeof commit!=='string'||!FULL_SHA.test(commit)||/^0+$/.test(commit))throw Error('Commit tidak valid.');
 // Evidence is an operator-supplied report, not trusted remote attestation.
 if(evidence!==null&&(!evidence||typeof evidence!=='object'||Array.isArray(evidence)||Object.keys(evidence).sort().join(',')!=='buildCheck,ci,commit,freePlan,licenses,liveSmoke,observation72h,rollback'||evidence.commit!==commit||!['success','failure','pending','unknown'].includes(evidence.ci)||!['success','failure','pending','unknown'].includes(evidence.buildCheck)||['freePlan','licenses','liveSmoke','observation72h','rollback'].some(k=>typeof evidence[k]!=='boolean')))throw Error('Evidence rilis tidak valid atau bukan commit ini.');
 const e=evidence??{};
 const blockers=[];
 if(e.ci!=='success')blockers.push('CI untuk SHA ini belum terbukti lulus.');
 if(e.buildCheck!=='success')blockers.push('Workers Builds SHA ini belum terbukti sukses; ambil log asli dan diagnosis.');
 if(e.freePlan!==true)blockers.push('Akun, kuota dan plan Free aktual belum diverifikasi.');
 if(e.licenses!==true)blockers.push('Hak distribusi dan third-party notices belum disetujui.');
 if(e.liveSmoke!==true)blockers.push('Smoke crypto/storage/koneksi pada akun uji berizin belum terbukti.');
 if(e.observation72h!==true)blockers.push('Observasi stabilitas 72 jam belum terbukti.');
 if(e.rollback!==true)blockers.push('Backup, Version ID dan kandidat rollback per klien belum ditinjau.');
 return {commit,reportedEvidence:evidence!==null,blockers,manualApprovalRequired:true,canDeploy:false,canPublish:false,canRollback:false};
}
function readRegular(root,p,max=16*1024*1024){
 const path=resolve(root,p),real=realpathSync(path),rel=relative(root,real),stat=lstatSync(path);
 if(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep)||real!==path||!stat.isFile()||stat.size>max)throw Error('File distribusi tidak reguler, di luar root, atau terlalu besar.');
 return readFileSync(path);
}
export function buildInventory(root,list,stageOutput){
 validateTrackedInventory(list,stageOutput);
 const files=list.map(path=>{const bytes=readRegular(root,path);return {path,bytes:bytes.length,sha256:sha(bytes)}});
 return {files,digest:sha(JSON.stringify(files))};
}
export function inspectBundle(root){
 const dir=resolve(root,'dist'),wasm=readdirSync(dir).filter(p=>/^[a-zA-Z0-9_-]+-nosimd\.wasm$/.test(p));
 if(wasm.length!==1)throw Error('Output WASM tunggal diperlukan.');
 const files=['index.js',wasm[0]].map(p=>{const b=readRegular(root,'dist/'+p);if(!b.length)throw Error('Output build kosong.');return {path:p,bytes:b.length,gzipBytes:gzipSync(b).length}});
 const gzipBytes=files.reduce((sum,e)=>sum+e.gzipBytes,0);
 // Internal conservative regression budget, not Cloudflare's account quota or upload calculation.
 if(gzipBytes>2.5*1024*1024)throw Error('Bundle melebihi budget regresi internal 2.5 MiB gzip.');
 return {files,gzipBytes,internalBudgetBytes:2.5*1024*1024};
}
export function runGate(args,root=fileURLToPath(new URL('../',import.meta.url)),out=console.log){
 if(!(args.length===1&&['--check','--inventory','--build-check'].includes(args[0])||args.length===2&&args[0]==='--evidence'&&safePath(args[1])))throw Error('Gunakan --check, --inventory, --build-check atau --evidence <relative.json>. Tidak ada apply.');
 root=realpathSync(root);
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']});
 const commit=git('rev-parse','HEAD').trim();
 if(git('status','--porcelain','--untracked-files=no').trim())throw Error('Tracked source harus bersih; commit dahulu perubahan yang ditinjau.');
 const readJson=p=>JSON.parse(readRegular(root,p).toString('utf8'));
 const configKind=validateProjectConfig(readJson('wrangler.jsonc'));validateSecretExample(readRegular(root,'.dev.vars.example').toString('utf8'));
 validateDependencyLock(readJson('package.json'),readJson('package-lock.json'),readRegular(root,'.node-version').toString('utf8'));
 const list=readJson('scripts/client-distribution-files.json');
 const inventory=buildInventory(root,list,git('ls-files','--stage','-z'));
 const result={status:'local-review-only',configKind,...releaseChecklist(commit,args[0]==='--evidence'?JSON.parse(readRegular(root,args[1],32768).toString('utf8')):null),fileCount:inventory.files.length,inventoryDigest:inventory.digest,...(args[0]==='--inventory'?{files:inventory.files}:{}),...(args[0]==='--build-check'?{bundle:inspectBundle(root)}:{})};
 out(JSON.stringify(result,null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{runGate(process.argv.slice(2))}catch{console.error('Release preflight gagal. Periksa Git, allowlist, lockfile, konfigurasi dan output dry-run. Gate tetap terkunci.');process.exitCode=1}
}
