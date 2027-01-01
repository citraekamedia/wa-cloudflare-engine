// Guided local-only dedicated client onboarding. No credentials, remote API,
// provisioning, Git writes, package installs, deployment or production access.
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {resolve,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline/promises';
import {isDeepStrictEqual} from 'node:util';
import {prepareClientPackage,resolvePackageDestination,writeClientPackage} from './client-package.mjs';
import {verifyClientPackage} from './client-package-verify.mjs';
import {validateDedicatedConfig,validateMasterConfig} from './client-preflight.mjs';
import {validateDependencyLock,validateSecretExample} from './release-gate.mjs';

const defaultRoot=fileURLToPath(new URL('../',import.meta.url));
const display=(out,value)=>out(JSON.stringify(value,null,2));
const json=b=>JSON.parse(b.toString('utf8'));
const savePhrase='BUAT PAKET';
function readRegular(root,name,max=16*1024*1024){
 const path=resolve(root,name),stat=lstatSync(path);
 if(realpathSync(path)!==path||!stat.isFile()||stat.size>max)throw Error('File konfigurasi lokal tidak reguler.');
 return readFileSync(path);
}
function newDestination(plan,destination){
 if(typeof destination!=='string'||!isAbsolute(destination))throw Error('Gunakan path absolut folder baru.');
 const target=resolvePackageDestination(plan,destination);
 try{lstatSync(target)}catch(e){if(e.code==='ENOENT')return target;throw e}
 throw Object.assign(Error('Folder tujuan sudah ada; tidak boleh ditimpa.'),{code:'EEXIST'});
}
function installationSteps(){
 return [
  {id:'trust',label:'Review sumber dari penerbit terpercaya, signature/lisensi dan manifest asli; simpan manifest di luar source.',state:'manual-pending'},
  {id:'repository',label:'Buat repository private sendiri dari source yang direview, satu riwayat Git baru; jangan hubungkan master.',state:'manual-pending'},
  {id:'local-tests',label:'Verifikasi lokal Node, dependency terkunci, audit, test, build dry-run, runtime dan review release gate.',state:'manual-pending',commands:['npm ci --ignore-scripts','npm audit --audit-level=high','npm test','npm run typecheck','npm run build','npm run test:runtime','npm run release:gate -- --build-check','npm run release:final -- --check']},
  {id:'account',label:'Setelah commit Git dedicated, siapkan evidence privat memakai client:account -- --template dan --review dari Dashboard; verifikasi Free, Worker baru, isolation SESSION, kuota dan resource berbayar. Hasil hanya review operator.',state:'manual-pending'},
  {id:'secrets',label:'Buat API_TOKEN minimal 32 karakter dan optional GEMINI_API_KEY secara privat setelah akun/izin ditinjau; jangan simpan value pada Git atau chat.',state:'manual-pending'},
  {id:'gate',label:'Persetujuan pemilik, hak distribusi, backup/rollback, validasi akun dan release gate; deployment belum diizinkan.',state:'blocked'},
  {id:'acceptance',label:'Pada lingkungan uji terpisah yang kelak disetujui, verifikasi version, health, auth, WhatsApp, crypto/storage dan observasi 72 jam.',state:'manual-pending'}
 ];
}
function planReport({workerName,sourceVersion,integrity=null,branding=null,nodeExpected='24.24.0'}){
 return {status:'installation-plan-review-only',workerName,sourceVersion,branding,integrity,
  checks:{dedicatedConfig:'pass',dependencyLock:'pass',blankSecretExample:'pass',nodeExpected,nodeActual:process.versions.node,nodeMatches:process.versions.node===nodeExpected},
  accountVerified:false,sourceAuthenticityVerified:false,realSecretsChecked:false,liveSmokeVerified:false,
  steps:installationSteps(),manualApprovalRequired:true,canDeploy:false,canPublish:false};
}
/** Review artifact from a trusted verifier before Git/dependencies exist. */
export function reviewClientDraft(destination,root=defaultRoot,out=console.log){
 root=realpathSync(root);validateMasterConfig(json(readRegular(root,'wrangler.jsonc')));
 const verified=verifyClientPackage(destination);
 const result=planReport({workerName:verified.workerName,sourceVersion:verified.sourceVersion,integrity:verified});
 display(out,result);return result;
}
/** Plan from a dedicated checkout. Does not substitute for the original package verification. */
export function planDedicatedInstall(root=defaultRoot,out=console.log){
 root=realpathSync(root);
 const config=json(readRegular(root,'wrangler.jsonc'));validateDedicatedConfig(config);
 if(!config.vars)throw Error('Branding publik dedicated wajib tersedia.');
 const pkg=json(readRegular(root,'package.json')),lock=json(readRegular(root,'package-lock.json')),node=readRegular(root,'.node-version').toString('utf8');
 validateDependencyLock(pkg,lock,node);
 validateSecretExample(readRegular(root,'.dev.vars.example',32768).toString('utf8'));
 const result=planReport({workerName:config.name,sourceVersion:pkg.version,branding:{name:config.vars.BRAND_NAME,owner:config.vars.BRAND_OWNER,mark:config.vars.BRAND_MARK},nodeExpected:node.trim()});
 display(out,result);return result;
}
/** Master operator wizard: show exact reviewed snapshot and ask before writing. */
export async function runDedicatedWizard(ask,root=defaultRoot,out=console.log){
 root=realpathSync(root);
 validateMasterConfig(json(readRegular(root,'wrangler.jsonc')));
 out('Wizard paket dedicated offline. Masukkan identitas publik saja; jangan ketik token, API key, nomor WA atau data pelanggan.');
 const slug=(await ask('Slug klien (huruf kecil, angka, tanda hubung): ')).trim(),name=await ask('Nama dashboard: '),owner=await ask('Nama usaha: '),mark=(await ask('Inisial logo (1–3 A-Z/0-9): ')).trim();
 const options={slug,branding:{name,owner,mark}};
 const plan=prepareClientPackage(options,root);
 const destination=newDestination(plan,await ask('Path absolut folder BARU di luar master: '));
 const config=json(plan.files.get('wrangler.jsonc'));
 display(out,{status:'preview-only',workerName:plan.manifest.workerName,sourceCommit:plan.manifest.sourceCommit,sourceVersion:plan.manifest.sourceVersion,fileCount:plan.manifest.files.length,inventoryDigest:plan.manifest.inventoryDigest,
  branding:{name:config.vars.BRAND_NAME,owner:config.vars.BRAND_OWNER,mark:config.vars.BRAND_MARK},destination,
  accountVerified:false,canDeploy:false,canPublish:false});
 if(await ask('Ketik BUAT PAKET untuk menulis draft lokal baru; selain itu batal: ')!==savePhrase){
  const result={status:'cancelled',canDeploy:false,canPublish:false};display(out,result);return result;
 }
 // Revalidate the exact master snapshot and destination after operator confirmation.
 const again=prepareClientPackage(options,root);
 if(!isDeepStrictEqual(again.manifest,plan.manifest))throw Error('Snapshot master berubah; ulangi review.');
 newDestination(again,destination);
 writeClientPackage(again,destination);
 const verified=verifyClientPackage(destination);
 if(verified.inventoryDigest!==plan.manifest.inventoryDigest)throw Error('Integritas draft berbeda dari preview.');
 const result={status:'draft-ready-review-only',destination,workerName:verified.workerName,sourceCommit:verified.sourceCommit,sourceVersion:verified.sourceVersion,
  fileCount:verified.fileCount,inventoryDigest:verified.inventoryDigest,signatureVerified:false,accountVerified:false,steps:installationSteps(),canDeploy:false,canPublish:false};
 display(out,result);return result;
}
export function parseOnboardArgs(args){
 if(args.length===0||args.length===1&&args[0]==='--create')return {mode:'create'};
 if(args.length===2&&args[0]==='--review'&&isAbsolute(args[1]))return {mode:'review',destination:args[1]};
 if(args.length===1&&args[0]==='--plan')return {mode:'plan'};
 throw Error('Gunakan --create, --review <path-absolut-paket> atau --plan. Tidak ada opsi apply/deploy.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const args=parseOnboardArgs(process.argv.slice(2));
  if(args.mode==='review')reviewClientDraft(args.destination);
  else if(args.mode==='plan')planDedicatedInstall();
  else{
   if(!process.stdin.isTTY)throw Error('Wizard create memerlukan terminal interaktif.');
   const rl=createInterface({input:process.stdin,output:process.stdout});
   try{await runDedicatedWizard(q=>rl.question(q))}finally{rl.close()}
  }
 }catch{console.error('Onboarding gagal. Periksa mode, checkout, branding, manifest dan folder tujuan; draft parsial atau tidak terverifikasi jangan digunakan. Tidak ada deployment.');process.exitCode=1}
}
