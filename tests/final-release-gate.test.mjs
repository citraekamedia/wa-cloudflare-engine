import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {finalEvidenceTemplate,assessFinalEvidence,auditCandidate,runFinalGate} from '../scripts/final-release-gate.mjs';
import {prepareClientPackage,writeClientPackage} from '../scripts/client-package.mjs';
import {createClientArchive} from '../scripts/client-archive.mjs';
import {reviewedMasterConfig} from '../scripts/client-preflight.mjs';
const binding={version:'0.9.9',storageEpoch:1,masterCommit:'a'.repeat(40),masterInventoryDigest:'a'.repeat(64),workerName:'wa-client-sample',archiveSha256:'b'.repeat(64),clientInventoryDigest:'c'.repeat(64),lockSha256:'d'.repeat(64),sbomSha256:'e'.repeat(64),noticesIndexSha256:'f'.repeat(64),upstreamEvidenceSha256:'1'.repeat(64),nativeSbomSha256:'2'.repeat(64),upstreamNoticesSha256:'3'.repeat(64)};
const now=Date.parse('2027-01-01T12:00:00.000Z'),at=h=>new Date(now+h*3600000).toISOString(),digest='d'.repeat(64),vid='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',vid2='11111111-2222-4333-8444-555555555555';
function complete(){
 const e=finalEvidenceTemplate(binding);
 Object.assign(e,{reportedAt:at(-1),ci:{...e.ci,reviewedBaseCommit:'e'.repeat(40),currentMainCommit:'e'.repeat(40),pushRunId:'1234',prRunId:'1235',status:'success',cleanInstall:true,securityReview:true},
 artifactTrust:{signatureVerified:true,keyFingerprint:digest,signatureEvidenceDigest:digest},
 testDeployment:{...e.testDeployment,testCommit:'b'.repeat(40),version:'0.9.9',versionId:vid,workersBuild:'success',isolated:true},
 account:{freePlan:true,quotaHeadroom:true,preflightDigest:digest,postDeploymentReviewDigest:'e'.repeat(64),observedAt:at(-1)},
 commercial:{platformAuthority:true,privacyReview:true,syntheticAiVerified:true,consentVerified:true,backupEncryptionVerified:true,evidenceDigest:digest},
 licenses:{ownerRights:true,notices:true,dependencyReview:true,sbomScopeReviewed:true,noticeGapsReviewed:true,sourceMappingReviewed:true,nativeCoverageReviewed:true,bundleReviewDigest:digest,unmappedInputReviewDigest:digest,rightsEvidenceDigest:digest,noticeReportSha256:digest,evidenceDigest:digest},
 smoke:{versionId:vid,at:at(-75),health:true,auth:true,crypto:true,storage:true,waConnect:true,sendReceive:true,reconnect:true},
 observation:{versionId:vid,start:at(-74),end:at(-1),complete:true,quotaOk:true,noCriticalIssues:true},
 recovery:{mode:'previous-version',backupDigest:digest,backupEncrypted:true,rollbackVersionId:vid2,rollbackCommit:'c'.repeat(40),recoveryPlanReviewed:true,restoreSeparate:true},
 approval:{maintainer:true,owner:true,evidenceDigest:digest}});
 return e;
}
const simulatedProof={...binding,signatureVerified:true,keyFingerprint:digest,signatureEvidenceDigest:digest,noticeReportSha256:digest};
const simulatedBundle={sourceCommit:binding.masterCommit,sourceInventoryDigest:binding.masterInventoryDigest,lockSha256:binding.lockSha256,configKind:'master',jsSizeMatchesMetafile:true,unmappedInputs:2,bundleReviewDigest:digest};
const review=e=>assessFinalEvidence(binding,e,now,simulatedProof,simulatedBundle);
test('blank release evidence is NO-GO; no action can be authorized even in a complete synthetic report',()=>{
 const blank=review(finalEvidenceTemplate(binding));assert.equal(blank.status,'no-go');assert.equal(blank.blockers.length,12);
 assert.ok(assessFinalEvidence(binding,complete(),now).blockers.includes('ARTIFACT_SIGNATURE_PENDING'));
 const full=review(complete());assert.equal(full.status,'manual-review-ready-not-authorized');assert.deepEqual(full.blockers,[]);
 for(const r of [blank,full]){for(const k of ['canMerge','canTag','canDeploy','canPublish','canRollback','canResetSession','externalEvidenceAuthenticated','commercialClearanceVerified'])assert.equal(r[k],false);assert.equal(r.manualApprovalRequired,true)}
});
test('all final gates independently fail closed on missing and contradictory evidence',()=>{
 for(const [path,value,blocker] of [
 ['ci.status','failure','EXACT_CI_EVIDENCE_PENDING'],['ci.prRunId','1234','EXACT_CI_EVIDENCE_PENDING'],['ci.currentMainCommit','f'.repeat(40),'EXACT_CI_EVIDENCE_PENDING'],
 ['artifactTrust.signatureVerified',false,'ARTIFACT_SIGNATURE_PENDING'],['testDeployment.isolated',false,'ISOLATED_WORKERS_BUILD_PENDING'],
 ['testDeployment.version','0.9.8','ISOLATED_WORKERS_BUILD_PENDING'],['account.freePlan',false,'FREE_ACCOUNT_EVIDENCE_PENDING'],
 ['account.observedAt',at(-7),'FREE_ACCOUNT_EVIDENCE_PENDING'],['account.postDeploymentReviewDigest',digest,'FREE_ACCOUNT_EVIDENCE_PENDING'],['commercial.platformAuthority',false,'COMMERCIAL_SECURITY_AND_PLATFORM_REVIEW_PENDING'],['commercial.syntheticAiVerified',null,'COMMERCIAL_SECURITY_AND_PLATFORM_REVIEW_PENDING'],['recovery.backupEncrypted',false,'RECOVERY_PLAN_PENDING'],['licenses.ownerRights',null,'LICENSE_CLEARANCE_PENDING'],['licenses.noticeReportSha256','f'.repeat(64),'LICENSE_CLEARANCE_PENDING'],['licenses.sbomScopeReviewed',false,'LICENSE_CLEARANCE_PENDING'],['licenses.nativeCoverageReviewed',false,'LICENSE_CLEARANCE_PENDING'],['licenses.bundleReviewDigest','f'.repeat(64),'DRY_RUN_COMPONENT_EVIDENCE_PENDING'],['licenses.unmappedInputReviewDigest',null,'DRY_RUN_COMPONENT_EVIDENCE_PENDING'],
 ['smoke.versionId',vid2,'LIVE_SMOKE_PENDING'],['smoke.crypto',false,'LIVE_SMOKE_PENDING'],
 ['observation.start',at(-72),'OBSERVATION_72H_PENDING'],['observation.end',at(1),'OBSERVATION_72H_PENDING'],
 ['observation.versionId',vid2,'OBSERVATION_72H_PENDING'],['observation.noCriticalIssues',false,'OBSERVATION_72H_PENDING'],
 ['recovery.rollbackVersionId',vid,'RECOVERY_PLAN_PENDING'],['recovery.restoreSeparate',false,'RECOVERY_PLAN_PENDING'],
 ['approval.owner',null,'OWNER_MAINTAINER_APPROVAL_PENDING'],['reportedAt',at(-25),'EVIDENCE_STALE_OR_MISSING']]){
  const e=complete(),[group,key]=path.split('.');if(key)e[group][key]=value;else e[group]=value;
  assert.ok(review(e).blockers.includes(blocker),path);
 }
});
test('strict schema and candidate identity reject re-bound or secret-like extra fields',()=>{
 for(const change of [e=>e.candidate.archiveSha256=digest,e=>e.ci.candidateCommit='b'.repeat(40),e=>e.testDeployment.inventoryDigest=digest,e=>e.account.apiToken='synthetic',e=>e.approval.evidenceDigest='0'.repeat(64),e=>e.reportedAt='2027-01-01',e=>e.smoke.health='true']){
  const e=complete();change(e);assert.throws(()=>review(e));
 }
});
test('fresh install recovery requires null prior version and still requires a reviewed backup',()=>{
 const e=complete();e.recovery.mode='fresh-install-no-prior';assert.ok(review(e).blockers.includes('RECOVERY_PLAN_PENDING'));
 e.recovery.rollbackVersionId=null;e.recovery.rollbackCommit=null;assert.equal(review(e).status,'manual-review-ready-not-authorized');
 e.recovery.backupDigest=null;assert.ok(review(e).blockers.includes('RECOVERY_PLAN_PENDING'));
});
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const git=(root,...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']});
function fixture(t){
 const parent=realpathSync(mkdtempSync(join(tmpdir(),'wa-final-')));t.after(()=>rmSync(parent,{recursive:true,force:true}));
 const root=join(parent,'master');mkdirSync(root);
 const paths=['.dev.vars.example','.node-version','package.json','package-lock.json','src/version.ts','src/ai-privacy.ts','src/backup-crypto-dashboard.ts','docs/CLIENT-COMMERCIAL-HARDENING.md','docs/CLIENT-QUICKSTART.md','docs/CLIENT-ACCOUNT-REVIEW.md','docs/CLIENT-USER-GUIDE.md','docs/CLIENT-SUPPORT-SOP.md','docs/CLIENT-HANDOVER.md','docs/CLIENT-DISTRIBUTION.md','docs/CLIENT-DEPENDENCY-INVENTORY.json','docs/BAILEYS-LICENSE.txt','docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md','docs/CLIENT-FINAL-REVIEW.md','scripts/client-package.mjs','scripts/client-package-verify.mjs','scripts/client-onboard.mjs','scripts/client-account.mjs','scripts/client-archive.mjs','scripts/client-license-inventory.mjs','scripts/final-release-gate.mjs','scripts/test-release-runtime.mjs','docs/CLIENT-COMMERCIAL-LICENSE.md','docs/CLIENT-SBOM.cdx.json','docs/THIRD-PARTY-NOTICES.md','scripts/client-sbom.mjs','scripts/client-notices.mjs','scripts/client-commercial-release.mjs','scripts/client-upstream-license.mjs','scripts/client-readiness.mjs','docs/CLIENT-LICENSE-READINESS.md','docs/CLIENT-UPSTREAM-LICENSE-EVIDENCE.json','docs/CLIENT-NATIVE-SBOM.cdx.json','docs/CLIENT-UPSTREAM-NOTICES.md',...JSON.parse(read('docs/CLIENT-UPSTREAM-LICENSE-EVIDENCE.json')).legalFiles.map(x=>x.file)];
 const src=Object.fromEntries(paths.map(p=>[p,read(p)]));src['README.md']='Synthetic review';src['wrangler.jsonc']=JSON.stringify(reviewedMasterConfig(),null,2)+'\n';
 src['scripts/client-distribution-files.json']=JSON.stringify([...Object.keys(src),'scripts/client-distribution-files.json'].sort(),null,2)+'\n';
 for(const [p,b] of Object.entries(src)){const file=join(root,p);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,b)}
 git(root,'init','-q');git(root,'config','user.name','Synthetic Test');git(root,'config','user.email','test@example.invalid');git(root,'config','core.autocrlf','false');git(root,'add','-A');git(root,'-c','commit.gpgsign=false','commit','-qm','Synthetic fixture');
 mkdirSync(join(root,'dist'));writeFileSync(join(root,'dist/index.js'),'// synthetic fixture only');writeFileSync(join(root,'dist/test-nosimd.wasm'),'synthetic');
 return {root,parent};
}
test('local final gate verifies exact committed bytes and refuses hidden tracked drift',t=>{
 const {root}=fixture(t),result=runFinalGate(['--check'],root,()=>{},now);
 assert.equal(result.status,'no-go-external-evidence-required');assert.equal(result.audit.version,'0.9.9');assert.equal(result.audit.localChecks.committedBytes,'pass');
 git(root,'update-index','--assume-unchanged','src/version.ts');writeFileSync(join(root,'src/version.ts'),'// changed');
 assert.throws(()=>auditCandidate(root));
});
test('final template binds exact committed master and archive, private empty report is NO-GO',t=>{
 const {root,parent}=fixture(t),draft=join(parent,'draft'),zip=join(parent,'review.zip'),report=join(parent,'private.json');
 writeClientPackage(prepareClientPackage({slug:'sample',branding:{name:'Asisten Uji',owner:'Toko Uji',mark:'TU'}},root),draft);
 const archive=createClientArchive(draft,zip,root),args=[zip,archive.archiveSha256];
 const e=runFinalGate(['--template',...args],root,()=>{},now);
 assert.equal(e.candidate.archiveSha256,archive.archiveSha256);assert.equal(e.candidate.workerName,'wa-client-sample');
 writeFileSync(report,JSON.stringify(e));
 assert.equal(runFinalGate(['--review',...args,report],root,()=>{},now).status,'no-go');
 assert.throws(()=>runFinalGate(['--template',zip,'e'.repeat(64)],root,()=>{},now));
 const inside=join(root,'private.json');writeFileSync(inside,JSON.stringify(e));assert.throws(()=>runFinalGate(['--review',...args,inside],root,()=>{},now));
});
