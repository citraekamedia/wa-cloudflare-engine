// Final candidate review, local-only. Never merges, tags, publishes, deploys,
// connects to Cloudflare/WhatsApp, resets sessions or changes production data.
import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {ENGINE_VERSION,STORAGE_EPOCH} from '../src/version.ts';
import {runGate,inspectBundle} from './release-gate.mjs';
import {verifyLicenseInventory} from './client-license-inventory.mjs';
import {matchClientArchiveToMaster} from './client-archive.mjs';
import {verifyCommercialMetadata,SBOM_PATH,NOTICES_PATH} from './client-sbom.mjs';
import {verifyCommercialReview} from './client-commercial-release.mjs';
import {verifyUpstreamMetadata,UPSTREAM_PATH,NATIVE_SBOM_PATH,UPSTREAM_INDEX_PATH} from './client-upstream-license.mjs';
import {buildBundleReview} from './client-readiness.mjs';
import {readPrivateReviewFile,MAX_NOTICE_REPORT} from './client-notices.mjs';

const defaultRoot=fileURLToPath(new URL('../',import.meta.url));
const hash=b=>createHash('sha256').update(b).digest('hex');
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v);
const nullableHex=(v,n)=>v===null||hex(v,n);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v)&&!/^0+$/.test(v.replaceAll('-',''));
const nullableUuid=v=>v===null||uuid(v);
const time=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const nullableTime=v=>v===null||time(v);
const nullableBool=v=>v===null||typeof v==='boolean';
const runId=v=>v===null||typeof v==='string'&&/^[1-9][0-9]{0,19}$/.test(v);
const state=v=>['success','failure','pending','unknown'].includes(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&isDeepStrictEqual(Object.keys(v).sort(),[...keys].sort());
const fail=()=>{throw Error('Final release evidence/source tidak cocok dengan kandidat yang ditinjau.');};
const noActions={manualApprovalRequired:true,canMerge:false,canTag:false,canDeploy:false,canPublish:false,canRollback:false,canResetSession:false};
const docs=['docs/CLIENT-QUICKSTART.md','docs/CLIENT-ACCOUNT-REVIEW.md','docs/CLIENT-USER-GUIDE.md','docs/CLIENT-SUPPORT-SOP.md','docs/CLIENT-HANDOVER.md','docs/CLIENT-DISTRIBUTION.md','docs/CLIENT-DEPENDENCY-INVENTORY.json','docs/BAILEYS-LICENSE.txt','docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md','docs/CLIENT-FINAL-REVIEW.md'];
const required=[...docs,'src/version.ts','scripts/client-package.mjs','scripts/client-package-verify.mjs','scripts/client-onboard.mjs','scripts/client-account.mjs','scripts/client-archive.mjs','scripts/client-license-inventory.mjs','scripts/final-release-gate.mjs','scripts/test-release-runtime.mjs','src/ai-privacy.ts','src/backup-crypto-dashboard.ts','docs/CLIENT-COMMERCIAL-HARDENING.md','docs/CLIENT-COMMERCIAL-LICENSE.md',SBOM_PATH,NOTICES_PATH,'scripts/client-sbom.mjs','scripts/client-notices.mjs','scripts/client-commercial-release.mjs','docs/CLIENT-LICENSE-READINESS.md',UPSTREAM_PATH,NATIVE_SBOM_PATH,UPSTREAM_INDEX_PATH,'scripts/client-upstream-license.mjs','scripts/client-readiness.mjs'];
const git=(root,...args)=>execFileSync('git',args,{cwd:root,maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
export function auditCandidate(root=defaultRoot){
 root=realpathSync(root);
 if(realpathSync(git(root,'rev-parse','--show-toplevel').toString().trim())!==root)fail();
 const review=runGate(['--inventory'],root,()=>{});
 const tracked=new Map(review.files.map(f=>[f.path,f]));
 if(required.some(p=>!tracked.has(p)||tracked.get(p).bytes===0))fail();
 // git status alone may miss assume-unchanged/skip-worktree. Verify every
 // reviewed byte against the exact committed blob, not merely the index.
 const content=new Map();
 for(const item of review.files){
  const bytes=git(root,'cat-file','blob',review.commit+':'+item.path);
  if(bytes.length!==item.bytes||hash(bytes)!==item.sha256)fail();
  if(['package.json','package-lock.json','docs/CLIENT-DEPENDENCY-INVENTORY.json','src/version.ts','docs/BAILEYS-LICENSE.txt','docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md',SBOM_PATH,NOTICES_PATH,UPSTREAM_PATH,NATIVE_SBOM_PATH,UPSTREAM_INDEX_PATH].includes(item.path)||item.path.startsWith('docs/UPSTREAM-'))content.set(item.path,bytes);
 }
 const json=p=>JSON.parse(content.get(p).toString('utf8'));
 const pkg=json('package.json'),lock=json('package-lock.json');
 if(pkg.version!==ENGINE_VERSION||STORAGE_EPOCH!==1||!content.get('src/version.ts').toString('utf8').includes("export const ENGINE_VERSION='"+ENGINE_VERSION+"';"))fail();
 const license=verifyLicenseInventory(lock,json('docs/CLIENT-DEPENDENCY-INVENTORY.json'));
 const commercialMetadata={...verifyCommercialMetadata(content),...verifyUpstreamMetadata(content)};
 const bundle=inspectBundle(root);
 if(git(root,'rev-parse','HEAD').toString().trim()!==review.commit||git(root,'status','--porcelain','--untracked-files=no').toString().trim())fail();
 return {root,configKind:review.configKind,version:ENGINE_VERSION,storageEpoch:STORAGE_EPOCH,commit:review.commit,inventoryDigest:review.inventoryDigest,fileCount:review.fileCount,
  localChecks:{committedBytes:'pass',config:'pass',version:'pass',dependencyLock:'pass',secretPlaceholders:'pass',requiredDocs:'pass',licenseMetadata:'pass',sbomNoticeIndex:'pass',upstreamLicenseNativeMetadata:'pass',bundleBudget:'pass'},
  bundle,commercialMetadata,license:{rootLicense:license.rootLicense,entryCount:license.entryCount,reviewFlags:license.reviewFlags}};
}
function publicAudit(ctx){
 const {root,...audit}=ctx;return audit;
}
const noEvidenceBlockers=['COMMERCIAL_SECURITY_AND_PLATFORM_REVIEW_PENDING','EXACT_CI_EVIDENCE_PENDING','ARTIFACT_SIGNATURE_PENDING','ISOLATED_WORKERS_BUILD_PENDING','FREE_ACCOUNT_EVIDENCE_PENDING','LICENSE_CLEARANCE_PENDING','DRY_RUN_COMPONENT_EVIDENCE_PENDING','LIVE_SMOKE_PENDING','OBSERVATION_72H_PENDING','RECOVERY_PLAN_PENDING','OWNER_MAINTAINER_APPROVAL_PENDING'];
export function candidateBinding(ctx,archive){
 if(ctx.configKind!=='master'||archive.sourceMatchedMaster!==true||archive.sourceCommit!==ctx.commit||archive.masterInventoryDigest!==ctx.inventoryDigest||archive.sourceVersion!==ctx.version||archive.storageEpoch!==ctx.storageEpoch)fail();
 return {version:ctx.version,storageEpoch:ctx.storageEpoch,masterCommit:ctx.commit,masterInventoryDigest:ctx.inventoryDigest,workerName:archive.workerName,
  archiveSha256:archive.archiveSha256,clientInventoryDigest:archive.inventoryDigest,lockSha256:archive.lockSha256,sbomSha256:archive.sbomSha256,noticesIndexSha256:archive.noticesIndexSha256,upstreamEvidenceSha256:archive.upstreamEvidenceSha256,nativeSbomSha256:archive.nativeSbomSha256,upstreamNoticesSha256:archive.upstreamNoticesSha256};
}
export function finalEvidenceTemplate(binding){
 return {schema:4,kind:'final-candidate-operator-evidence',candidate:{...binding},reportedAt:null,
  ci:{candidateCommit:binding.masterCommit,reviewedBaseCommit:null,currentMainCommit:null,pushRunId:null,prRunId:null,status:'unknown',cleanInstall:null,securityReview:null},
  artifactTrust:{signatureVerified:null,keyFingerprint:null,signatureEvidenceDigest:null},
  testDeployment:{workerName:binding.workerName,testCommit:null,inventoryDigest:binding.clientInventoryDigest,version:null,versionId:null,workersBuild:'unknown',isolated:null},
  account:{freePlan:null,quotaHeadroom:null,preflightDigest:null,postDeploymentReviewDigest:null,observedAt:null},
  commercial:{platformAuthority:null,privacyReview:null,syntheticAiVerified:null,consentVerified:null,backupEncryptionVerified:null,evidenceDigest:null},
  licenses:{ownerRights:null,notices:null,dependencyReview:null,sbomScopeReviewed:null,noticeGapsReviewed:null,sourceMappingReviewed:null,nativeCoverageReviewed:null,bundleReviewDigest:null,unmappedInputReviewDigest:null,rightsEvidenceDigest:null,noticeReportSha256:null,evidenceDigest:null},
  smoke:{versionId:null,at:null,health:null,auth:null,crypto:null,storage:null,waConnect:null,sendReceive:null,reconnect:null},
  observation:{versionId:null,start:null,end:null,complete:null,quotaOk:null,noCriticalIssues:null},
  recovery:{mode:'unknown',backupDigest:null,backupEncrypted:null,rollbackVersionId:null,rollbackCommit:null,recoveryPlanReviewed:null,restoreSeparate:null},
  approval:{maintainer:null,owner:null,evidenceDigest:null}};
}
function validateEvidence(binding,e){
 const model=finalEvidenceTemplate(binding);
 if(!exact(e,Object.keys(model))||e.schema!==model.schema||e.kind!==model.kind||!isDeepStrictEqual(e.candidate,binding)||!nullableTime(e.reportedAt))fail();
 for(const k of ['ci','artifactTrust','testDeployment','account','commercial','licenses','smoke','observation','recovery','approval']){
  if(!exact(e[k],Object.keys(model[k])))fail();
  for(const [key,v] of Object.entries(e[k])){
   if(/Digest$|Fingerprint$|Sha256$/.test(key)&&!nullableHex(v,64))fail();
   if(/Commit$/.test(key)&&!nullableHex(v,40))fail();
  }
 }
 const c=e.ci,a=e.artifactTrust,d=e.testDeployment,q=e.account,m=e.commercial,l=e.licenses,s=e.smoke,o=e.observation,r=e.recovery,p=e.approval;
 if(c.candidateCommit!==binding.masterCommit||!state(c.status)||!runId(c.pushRunId)||!runId(c.prRunId)||![c.cleanInstall,c.securityReview,a.signatureVerified,d.isolated,q.freePlan,q.quotaHeadroom,m.platformAuthority,m.privacyReview,m.syntheticAiVerified,m.consentVerified,m.backupEncryptionVerified,l.ownerRights,l.notices,l.dependencyReview,l.sbomScopeReviewed,l.noticeGapsReviewed,l.sourceMappingReviewed,l.nativeCoverageReviewed,s.health,s.auth,s.crypto,s.storage,s.waConnect,s.sendReceive,s.reconnect,o.complete,o.quotaOk,o.noCriticalIssues,r.backupEncrypted,r.recoveryPlanReviewed,r.restoreSeparate,p.maintainer,p.owner].every(nullableBool))fail();
 if(d.workerName!==binding.workerName||d.inventoryDigest!==binding.clientInventoryDigest||!nullableUuid(d.versionId)||!state(d.workersBuild)||!(d.version===null||typeof d.version==='string'&&/^\d+\.\d+\.\d+$/.test(d.version)))fail();
 if(!nullableTime(q.observedAt)||!nullableTime(s.at)||!nullableTime(o.start)||!nullableTime(o.end)||!nullableUuid(s.versionId)||!nullableUuid(o.versionId)||!nullableUuid(r.rollbackVersionId)||!['unknown','previous-version','fresh-install-no-prior'].includes(r.mode))fail();
}
export function assessFinalEvidence(binding,e,now=Date.now(),proof=null,bundleProof=null){
 validateEvidence(binding,e);
 if(!Number.isFinite(now))fail();
 const blockers=[],check=(ok,code)=>{if(!ok)blockers.push(code)};
 const fresh=(v,hours)=>v!==null&&Date.parse(v)<=now&&now-Date.parse(v)<=hours*3600000;
 const c=e.ci,a=e.artifactTrust,d=e.testDeployment,q=e.account,l=e.licenses,s=e.smoke,o=e.observation,r=e.recovery,p=e.approval,m=e.commercial;
 check(fresh(e.reportedAt,24),'EVIDENCE_STALE_OR_MISSING');
 check(c.status==='success'&&hex(c.reviewedBaseCommit,40)&&c.reviewedBaseCommit===c.currentMainCommit&&c.reviewedBaseCommit!==binding.masterCommit&&c.pushRunId!==null&&c.prRunId!==null&&c.pushRunId!==c.prRunId&&c.cleanInstall===true&&c.securityReview===true,'EXACT_CI_EVIDENCE_PENDING');
 const signatureMatched=proof!==null&&proof.signatureVerified===true&&Object.keys(binding).every(k=>proof[k]===binding[k])&&proof.keyFingerprint===a.keyFingerprint&&proof.signatureEvidenceDigest===a.signatureEvidenceDigest;
 check(signatureMatched&&a.signatureVerified===true&&hex(a.keyFingerprint,64)&&hex(a.signatureEvidenceDigest,64),'ARTIFACT_SIGNATURE_PENDING');
 check(d.workersBuild==='success'&&d.isolated===true&&hex(d.testCommit,40)&&d.testCommit!==binding.masterCommit&&d.version===binding.version&&uuid(d.versionId),'ISOLATED_WORKERS_BUILD_PENDING');
 check(q.freePlan===true&&q.quotaHeadroom===true&&hex(q.preflightDigest,64)&&hex(q.postDeploymentReviewDigest,64)&&q.preflightDigest!==q.postDeploymentReviewDigest&&fresh(q.observedAt,6)&&q.observedAt.slice(0,10)===new Date(now).toISOString().slice(0,10),'FREE_ACCOUNT_EVIDENCE_PENDING');
 check([m.platformAuthority,m.privacyReview,m.syntheticAiVerified,m.consentVerified,m.backupEncryptionVerified].every(v=>v===true)&&hex(m.evidenceDigest,64),'COMMERCIAL_SECURITY_AND_PLATFORM_REVIEW_PENDING');
 const bundleMatched=bundleProof!==null&&bundleProof.sourceCommit===binding.masterCommit&&bundleProof.sourceInventoryDigest===binding.masterInventoryDigest&&bundleProof.lockSha256===binding.lockSha256&&bundleProof.configKind==='master'&&bundleProof.jsSizeMatchesMetafile===true&&Number.isSafeInteger(bundleProof.unmappedInputs)&&bundleProof.unmappedInputs>=0&&(bundleProof.unmappedInputs===0||hex(l.unmappedInputReviewDigest,64))&&bundleProof.bundleReviewDigest===l.bundleReviewDigest&&hex(l.bundleReviewDigest,64);
 check(bundleMatched,'DRY_RUN_COMPONENT_EVIDENCE_PENDING');
 check(l.ownerRights===true&&l.notices===true&&l.dependencyReview===true&&l.sbomScopeReviewed===true&&l.noticeGapsReviewed===true&&l.sourceMappingReviewed===true&&l.nativeCoverageReviewed===true&&hex(l.rightsEvidenceDigest,64)&&bundleMatched&&signatureMatched&&hex(l.noticeReportSha256,64)&&l.noticeReportSha256===proof.noticeReportSha256&&hex(l.evidenceDigest,64),'LICENSE_CLEARANCE_PENDING');
 check(uuid(d.versionId)&&s.versionId===d.versionId&&s.at!==null&&Date.parse(s.at)<=now&&[s.health,s.auth,s.crypto,s.storage,s.waConnect,s.sendReceive,s.reconnect].every(v=>v===true),'LIVE_SMOKE_PENDING');
 check(uuid(d.versionId)&&o.versionId===d.versionId&&s.at!==null&&o.start!==null&&o.end!==null&&Date.parse(s.at)<=Date.parse(o.start)&&Date.parse(o.end)-Date.parse(o.start)>=72*3600000&&fresh(o.end,24)&&o.complete===true&&o.quotaOk===true&&o.noCriticalIssues===true,'OBSERVATION_72H_PENDING');
 check(r.recoveryPlanReviewed===true&&r.restoreSeparate===true&&r.backupEncrypted===true&&hex(r.backupDigest,64)&&((r.mode==='previous-version'&&uuid(r.rollbackVersionId)&&r.rollbackVersionId!==d.versionId&&hex(r.rollbackCommit,40)&&r.rollbackCommit!==d.testCommit)||(r.mode==='fresh-install-no-prior'&&r.rollbackVersionId===null&&r.rollbackCommit===null)),'RECOVERY_PLAN_PENDING');
 check(p.maintainer===true&&p.owner===true&&hex(p.evidenceDigest,64),'OWNER_MAINTAINER_APPROVAL_PENDING');
 return {status:blockers.length?'no-go':'manual-review-ready-not-authorized',candidate:binding,blockers,evidenceType:'operator-reported-not-provider-attested',externalEvidenceAuthenticated:false,artifactCryptographicallyVerified:signatureMatched,dryRunComponentsMatched:bundleMatched,commercialClearanceVerified:false,...noActions};
}
function privateJson(root,path){
 if(typeof path!=='string'||!isAbsolute(path))fail();
 const target=resolve(path),rel=relative(root,target),stat=lstatSync(target);
 if(rel===''||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep))||realpathSync(target)!==target||!stat.isFile()||stat.nlink!==1||stat.size>32768)fail();
 return JSON.parse(readFileSync(target,'utf8'));
}
export function runFinalGate(args,root=defaultRoot,out=console.log,now=Date.now()){
 if(!(args.length===1&&args[0]==='--check'||args.length===3&&args[0]==='--template'||args.length===4&&args[0]==='--review'||args.length===8&&args[0]==='--review-signed'))fail();
 const ctx=auditCandidate(root);
 let result;
 if(args[0]==='--check')result={status:'no-go-external-evidence-required',audit:publicAudit(ctx),blockers:noEvidenceBlockers,...noActions};
 else{
  const archive=matchClientArchiveToMaster(args[1],args[2],ctx.root),binding=candidateBinding(ctx,archive);
  let proof=null,bundleProof=null;
  if(args[0]==='--review-signed'){proof=verifyCommercialReview({archivePath:args[1],expectedArchiveSha256:args[2],noticeBytes:readPrivateReviewFile(args[4],ctx.root,MAX_NOTICE_REPORT),manifestBytes:readPrivateReviewFile(args[5],ctx.root,16384),publicPem:readPrivateReviewFile(args[6],ctx.root,16384),expectedFingerprint:args[7]});bundleProof=buildBundleReview(ctx.root);}
  result=args[0]==='--template'?finalEvidenceTemplate(binding):{audit:publicAudit(ctx),...assessFinalEvidence(binding,privateJson(ctx.root,args[3]),now,proof,bundleProof)};
 }
 out(JSON.stringify(result,null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const result=runFinalGate(process.argv.slice(2));if(result.status==='no-go')process.exitCode=2}
 catch{console.error('Final review gagal. Periksa source committed, dry-run build, ZIP/digest dan evidence privat. Gate tidak membuka deployment.');process.exitCode=1}
}
