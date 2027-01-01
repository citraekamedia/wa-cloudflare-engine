// Local-only reviewed source snapshot for a dedicated client's clean install.
// No network, Git writes, provisioning, publishing, zip, deploy, or production data.
import {STORAGE_EPOCH} from '../src/version.ts';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,relative,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {runGate} from './release-gate.mjs';
import {validateMasterConfig} from './client-preflight.mjs';
import {createClientSetup} from './client-setup.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const json=b=>JSON.parse(b.toString('utf8'));
const jsonBytes=v=>Buffer.from(JSON.stringify(v,null,2)+'\n');
const limit=32*1024*1024;
// Internal operator/deployment history is deliberately omitted from the client draft.
const masterDocs=new Set(['docs/AUDIT.md','docs/CLOUDFLARE-GITHUB.md','docs/DEDICATED-CLIENT.md','docs/RELEASE-GATE.md','docs/TEST-RESULTS.md','docs/npm-audit.json']);
const required=['README.md','wrangler.jsonc','package.json','package-lock.json','.dev.vars.example','.node-version','scripts/client-distribution-files.json','docs/CLIENT-QUICKSTART.md'];
const git=(root,...args)=>execFileSync('git',args,{cwd:root,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
const inside=(root,path)=>{const r=relative(root,path);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep))};

export function prepareClientPackage({slug,branding},root=fileURLToPath(new URL('../',import.meta.url))){
 root=realpathSync(root);
 if(realpathSync(git(root,'rev-parse','--show-toplevel').toString('utf8').trim())!==root)throw Error('Gunakan root repository master.');
 const review=runGate(['--inventory'],root,()=>{});
 if(review.configKind!=='master')throw Error('Paket hanya boleh dibuat dari master yang ditinjau.');
 const source=new Map();let total=0;
 for(const item of review.files){
  // Export exact committed blobs; reject worktree/index drift instead of copying local files.
  const bytes=git(root,'cat-file','blob',review.commit+':'+item.path);
  if(bytes.length!==item.bytes||hash(bytes)!==item.sha256)throw Error('Isi checkout berbeda dari commit. Gunakan checkout bersih dengan line endings yang cocok.');
  total+=bytes.length;if(total>limit)throw Error('Paket melampaui budget source lokal.');
  source.set(item.path,bytes);
 }
 if(git(root,'rev-parse','HEAD').toString('utf8').trim()!==review.commit||git(root,'status','--porcelain','--untracked-files=no').toString('utf8').trim())throw Error('Commit/checkout berubah selama review.');
 for(const path of required)if(!source.has(path))throw Error('File wajib paket tidak ditemukan.');
 const master=json(source.get('wrangler.jsonc'));validateMasterConfig(master);
 const config=createClientSetup(master,slug,branding);
 const files=new Map([...source].filter(([path])=>!masterDocs.has(path)));
 files.set('wrangler.jsonc',jsonBytes(config));
 files.set('README.md',Buffer.from('# '+config.name+'\n\n'+source.get('docs/CLIENT-QUICKSTART.md').toString('utf8')));
 const sorted=[...files.keys()].sort();files.set('scripts/client-distribution-files.json',jsonBytes(sorted));
 const inventory=sorted.map(path=>({path,bytes:files.get(path).length,sha256:hash(files.get(path))}));
 const manifest={schema:1,type:'dedicated-client-review',sourceCommit:review.commit,masterInventoryDigest:review.inventoryDigest,
  workerName:config.name,sourceVersion:json(source.get('package.json')).version,storageEpoch:STORAGE_EPOCH,files:inventory,inventoryDigest:hash(JSON.stringify(inventory)),
  omittedMasterDocs:[...source.keys()].filter(p=>masterDocs.has(p)).sort(),sourceHistoryIncluded:false,untrackedFilesIncluded:false,reviewRequired:true,canDeploy:false,canPublish:false};
 return {root,files,manifest};
}

// The outer directory must be newly created and outside the master. Its source/
// is ready for a new independent Git repository only after manual review.
// Manifest is written last; absent manifest means the export is incomplete.
export function resolvePackageDestination(plan,destination){
 if(typeof destination!=='string'||!destination.trim())throw Error('Folder tujuan diperlukan.');
 const target=resolve(destination),parent=dirname(target);
 if(realpathSync(parent)!==parent||inside(plan.root,target))throw Error('Folder tujuan harus baru, di luar master, dengan parent lokal reguler.');
 return target;
}
export function writeClientPackage(plan,destination){
 const target=resolvePackageDestination(plan,destination);
 mkdirSync(target,{mode:0o700}); // EEXIST: do not overwrite even an empty directory.
 const sourceRoot=resolve(target,'source');mkdirSync(sourceRoot,{mode:0o700});
 for(const item of plan.manifest.files){
  const bytes=plan.files.get(item.path);
  const file=resolve(sourceRoot,item.path);
  if(!inside(sourceRoot,file)||file===sourceRoot||!Buffer.isBuffer(bytes)||bytes.length!==item.bytes||hash(bytes)!==item.sha256)throw Error('Paket berubah sejak review.');
  mkdirSync(dirname(file),{recursive:true,mode:0o700});
  writeFileSync(file,bytes,{flag:'wx',mode:0o600});
 }
 writeFileSync(resolve(target,'client-package-manifest.json'),jsonBytes(plan.manifest),{flag:'wx',mode:0o600});
 return target;
}

export function parsePackageOptions(args){
 if(!(args.length===5||args.length===7&&args[5]==='--write')||args[0]!=='--client')throw Error('Gunakan --client <slug> <nama> <owner> <mark> [--write <folder-baru>]');
 return {slug:args[1],branding:{name:args[2],owner:args[3],mark:args[4]},destination:args[6]};
}
export function runClientPackage(args,root=fileURLToPath(new URL('../',import.meta.url)),out=console.log){
 const options=parsePackageOptions(args);
 const plan=prepareClientPackage(options,root);
 if(options.destination!==undefined)writeClientPackage(plan,options.destination);
 out(JSON.stringify({mode:options.destination===undefined?'preview-only':'local-draft-written',...plan.manifest},null,2));
 return plan.manifest;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{runClientPackage(process.argv.slice(2))}catch{console.error('Paket gagal. Periksa baseline, Git bersih, slug/branding publik dan folder tujuan. Folder tanpa manifest lengkap tidak boleh digunakan. Tidak ada deploy.');process.exitCode=1}
}
