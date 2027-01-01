// Local operator-evidence review for fresh dedicated clients.
// No Cloudflare API, credentials, network, Git mutations, provisioning or deployment.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {runGate} from './release-gate.mjs';
import {validateDedicatedConfig} from './client-preflight.mjs';

export const LIMITS_REVIEWED='2027-01-01';
export const FREE_LIMITS=Object.freeze({
 workersRequests:100000,doRequests:100000,doDurationGBSeconds:13000,sqlRowsRead:5000000,sqlRowsWritten:100000,
 observabilityIngestBytes:500000000,sqlStorageBytes:5000000000,buildMinutes:3000,workerCount:100,cronCount:5
});
const metrics=Object.keys(FREE_LIMITS),forecastKeys=metrics.filter(k=>!['workerCount','cronCount'].includes(k));
const decimal=new Set(['doDurationGBSeconds','buildMinutes']);
const masterRepo='citraekamedia/wa-cloudflare-engine',defaultRoot=fileURLToPath(new URL('../',import.meta.url));
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join(',')===[...keys].sort().join(',');
const nullableBool=v=>v===null||typeof v==='boolean';
const accountId=v=>v===null||typeof v==='string'&&/^[a-f0-9]{32}$/.test(v)&&!/^0+$/.test(v);
const repoName=v=>v===null||typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(v)&&!['.','..'].includes(v.split('/')[1]);
const canonicalRepo=v=>v===null?null:v.toLowerCase();
const isoDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString().slice(0,10)===v;
const isoInstant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const value=(v,k)=>v===null||typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER&&(decimal.has(k)||Number.isSafeInteger(v));
const enumOf=(v,list)=>list.includes(v);
const fail=()=>{throw Error('Format evidence akun tidak valid. Gunakan template untuk source dedicated ini.');};
const blank=keys=>Object.fromEntries(keys.map(k=>[k,null]));
const accountKeys=['clientAccountId','masterAccountId','workersPlan','ownerApproved','dedicatedAccount','paidServicesPresent','targetWorker','targetNamespace','workersDevReady'];
const repoKeys=['clientRepo','private','independent','autoDeployDisabled'];
const guardKeys=['newSecretsPlanned','noImportedSession','noPaidResourcesPlanned','limitsRechecked'];
const usageKeys=['scope','dailyPeriod','utcDate','buildCycleStart','buildCycleEnd','values'];
const evidenceKeys=['schema','kind','workerName','sourceCommit','inventoryDigest','configFingerprint','observedAt','account','repository','safeguards','usage','forecast'];
const currentDay=now=>new Date(now).toISOString().slice(0,10);
function originRepo(url){
 const match=/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9-]+\/[A-Za-z0-9_.-]+)$/.exec(url);
 const name=match?.[1].replace(/\.git$/,'')??null;
 return name&&repoName(name)?canonicalRepo(name):null;
}
const git=(root,...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:32768,stdio:['ignore','pipe','pipe']}).trim();
export function inspectOrigin(root){
 const names=git(root,'remote').split('\n').filter(Boolean);
 if(names.length===0)return null;
 if(names.length!==1||names[0]!=='origin')return 'invalid';
 const urls=[...git(root,'remote','get-url','--all','origin').split('\n'),...git(root,'remote','get-url','--push','--all','origin').split('\n')];
 const repos=urls.map(originRepo);
 return repos.every(r=>r&&r===repos[0])?repos[0]:'invalid';
}
export function dedicatedAccountContext(root=defaultRoot){
 root=realpathSync(root);
 const configPath=resolve(root,'wrangler.jsonc');
 if(realpathSync(configPath)!==configPath||!lstatSync(configPath).isFile()||lstatSync(configPath).size>32768)fail();
 const config=JSON.parse(readFileSync(configPath,'utf8'));validateDedicatedConfig(config);
 if(!config.vars||realpathSync(git(root,'rev-parse','--show-toplevel'))!==root)fail();
 const review=runGate(['--check'],root,()=>{});
 if(review.configKind!=='dedicated')fail();
 return {root,workerName:config.name,sourceCommit:review.commit,inventoryDigest:review.inventoryDigest,configFingerprint:hash(config),origin:inspectOrigin(root)};
}
export function accountEvidenceTemplate(ctx){
 return {schema:1,kind:'fresh-dedicated-account-review',workerName:ctx.workerName,sourceCommit:ctx.sourceCommit,inventoryDigest:ctx.inventoryDigest,configFingerprint:ctx.configFingerprint,observedAt:null,
  account:{...blank(accountKeys),workersPlan:'unknown',targetWorker:'unknown',targetNamespace:'unknown'},
  repository:blank(repoKeys),safeguards:blank(guardKeys),
  usage:{scope:'account-wide',dailyPeriod:'utc-day-to-date',utcDate:null,buildCycleStart:null,buildCycleEnd:null,values:blank(metrics)},forecast:blank(forecastKeys)};
}
function validateEvidence(e){
 if(!exact(e,evidenceKeys)||e.schema!==1||e.kind!=='fresh-dedicated-account-review'||typeof e.workerName!=='string'||!/^wa-client-[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(e.workerName)
  ||typeof e.sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(e.sourceCommit)||typeof e.inventoryDigest!=='string'||!/^[a-f0-9]{64}$/.test(e.inventoryDigest)||typeof e.configFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(e.configFingerprint)||(e.observedAt!==null&&!isoInstant(e.observedAt)))fail();
 const a=e.account,r=e.repository,g=e.safeguards,u=e.usage;
 if(!exact(a,accountKeys)||!accountId(a.clientAccountId)||!accountId(a.masterAccountId)||!enumOf(a.workersPlan,['free','paid','unknown'])||
  !enumOf(a.targetWorker,['absent','exists','unknown'])||!enumOf(a.targetNamespace,['absent','exists','unknown'])||!['ownerApproved','dedicatedAccount','paidServicesPresent','workersDevReady'].every(k=>nullableBool(a[k])))fail();
 if(!exact(r,repoKeys)||!repoName(r.clientRepo)||!['private','independent','autoDeployDisabled'].every(k=>nullableBool(r[k]))||!exact(g,guardKeys)||!guardKeys.every(k=>nullableBool(g[k])))fail();
 if(!exact(u,usageKeys)||!enumOf(u.scope,['account-wide','unknown'])||!enumOf(u.dailyPeriod,['utc-day-to-date','unknown'])||!['utcDate','buildCycleStart','buildCycleEnd'].every(k=>u[k]===null||isoDay(u[k]))||!exact(u.values,metrics)||!metrics.every(k=>value(u.values[k],k))||!exact(e.forecast,forecastKeys)||!forecastKeys.every(k=>value(e.forecast[k],k)))fail();
}
export function reviewAccountEvidence(ctx,e,now=Date.now()){
 validateEvidence(e);
 if(!Number.isFinite(now))fail();
 const blockers=[],warnings=[],block=code=>blockers.push(code),check=(ok,code)=>{if(!ok)block(code)};
 check(e.workerName===ctx.workerName&&e.sourceCommit===ctx.sourceCommit&&e.inventoryDigest===ctx.inventoryDigest&&e.configFingerprint===ctx.configFingerprint,'SOURCE_OR_CONFIG_MISMATCH');
 const a=e.account,r=e.repository,g=e.safeguards,u=e.usage,t=e.observedAt===null?NaN:Date.parse(e.observedAt),day=currentDay(now);
 check(Number.isFinite(t)&&t<=now&&now-t<=6*3600000&&currentDay(t)===day,'STALE_OR_MISSING_OBSERVATION');
 check(a.clientAccountId!==null&&a.masterAccountId!==null&&a.clientAccountId!==a.masterAccountId,'ACCOUNT_NOT_DISTINCT');
 check(a.workersPlan==='free','WORKERS_FREE_NOT_CONFIRMED');
 check(a.ownerApproved===true&&a.dedicatedAccount===true,'ACCOUNT_OWNERSHIP_OR_ISOLATION_PENDING');
 check(a.paidServicesPresent===false&&g.noPaidResourcesPlanned===true,'PAID_RESOURCES_NOT_EXCLUDED');
 check(a.targetWorker==='absent'&&a.targetNamespace==='absent','TARGET_NOT_CONFIRMED_NEW');
 check(a.workersDevReady===true,'WORKERS_DEV_PENDING');
 const name=canonicalRepo(r.clientRepo);
 check(name!==null&&name!==masterRepo&&ctx.origin===name,'REPOSITORY_ORIGIN_MISMATCH');
 check(r.private===true&&r.independent===true&&r.autoDeployDisabled===true,'PRIVATE_INDEPENDENT_REPO_OR_AUTO_DEPLOY_PENDING');
 check(g.newSecretsPlanned===true&&g.noImportedSession===true,'SECRET_OR_SESSION_ISOLATION_PENDING');
 check(g.limitsRechecked===true,'ACCOUNT_LIMITS_NOT_RECHECKED');
 check(u.scope==='account-wide'&&u.dailyPeriod==='utc-day-to-date'&&u.utcDate===day,'USAGE_NOT_CURRENT_UTC_ACCOUNT_WIDE');
 check(u.buildCycleStart!==null&&u.buildCycleEnd!==null&&u.buildCycleStart<=day&&day<u.buildCycleEnd&&u.buildCycleStart<u.buildCycleEnd&&(Date.parse(u.buildCycleEnd)-Date.parse(u.buildCycleStart))/86400000<=35,'BUILD_CYCLE_UNKNOWN_OR_STALE');
 const quota=metrics.map(metric=>{
  const used=u.values[metric],planned=['workerCount','cronCount'].includes(metric)?1:e.forecast[metric],limit=FREE_LIMITS[metric];
  if(used===null||planned===null){block('QUOTA_UNKNOWN:'+metric);return {metric,used,planned,limit,projected:null,remaining:null,percent:null,state:'unknown'}}
  if(forecastKeys.includes(metric)&&planned===0)block('FORECAST_ZERO_FOR_ACTIVE_INSTALL:'+metric);
  const projected=used+planned;
  // 80% is a conservative operator warning, not a Cloudflare enforcement threshold.
  const state=projected>=limit?'blocked':projected>=limit*0.8?'warning':'within-budget';
  if(state==='blocked')block('QUOTA_NO_HEADROOM:'+metric);
  if(state==='warning')warnings.push('QUOTA_AT_LEAST_80_PERCENT:'+metric);
  return {metric,used,planned,limit,projected,remaining:limit-projected,percent:Math.round(projected/limit*10000)/100,state};
 });
 return {status:blockers.length?'blocked':'manual-review-required',workerName:ctx.workerName,sourceCommit:ctx.sourceCommit,inventoryDigest:ctx.inventoryDigest,
  configFingerprint:ctx.configFingerprint,limitsReviewed:LIMITS_REVIEWED,observedAt:e.observedAt,usageDayUTC:day,quota,blockers,warnings,
  evidenceType:'operator-reported-not-api-verified',accountVerified:false,sourceAuthenticityVerified:false,forecastGuaranteed:false,manualApprovalRequired:true,canDeploy:false,canPublish:false};
}
function readPrivateEvidence(root,path){
 if(typeof path!=='string'||!isAbsolute(path))fail();
 const target=resolve(path),rel=relative(root,target),stat=lstatSync(target);
 if(rel===''||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep))||realpathSync(target)!==target||!stat.isFile()||stat.nlink!==1||stat.size>32768)fail();
 return JSON.parse(readFileSync(target,'utf8'));
}
export function runAccountReview(args,root=defaultRoot,out=console.log,now=Date.now()){
 if(!(args.length===1&&args[0]==='--template'||args.length===2&&args[0]==='--review'&&isAbsolute(args[1])))fail();
 const ctx=dedicatedAccountContext(root);
 const result=args[0]==='--template'?accountEvidenceTemplate(ctx):reviewAccountEvidence(ctx,readPrivateEvidence(ctx.root,args[1]),now);
 out(JSON.stringify(result,null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const result=runAccountReview(process.argv.slice(2));if(result.status==='blocked')process.exitCode=2}
 catch{console.error('Review akun gagal. Gunakan source dedicated bersih, template yang cocok dan file evidence privat di luar repo. Tidak ada deployment.');process.exitCode=1}
}
