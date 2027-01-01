import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync,realpathSync,symlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createClientSetup} from '../scripts/client-setup.mjs';
import {reviewedMasterConfig} from '../scripts/client-preflight.mjs';
import {accountEvidenceTemplate,reviewAccountEvidence,dedicatedAccountContext,runAccountReview,FREE_LIMITS,inspectOrigin} from '../scripts/client-account.mjs';

const now=Date.parse('2027-01-01T05:00:00.000Z');
const ctx={workerName:'wa-client-test',sourceCommit:'a'.repeat(40),inventoryDigest:'b'.repeat(64),configFingerprint:'c'.repeat(64),origin:'synthetic-owner/client-test'};
const full=(context=ctx)=>{
 const e=accountEvidenceTemplate(context);
 e.observedAt=new Date(now-60000).toISOString();
 Object.assign(e.account,{clientAccountId:'1'.repeat(32),masterAccountId:'2'.repeat(32),workersPlan:'free',ownerApproved:true,dedicatedAccount:true,paidServicesPresent:false,targetWorker:'absent',targetNamespace:'absent',workersDevReady:true});
 Object.assign(e.repository,{clientRepo:'Synthetic-Owner/client-test',private:true,independent:true,autoDeployDisabled:true});
 Object.assign(e.safeguards,{newSecretsPlanned:true,noImportedSession:true,noPaidResourcesPlanned:true,limitsRechecked:true});
 Object.assign(e.usage,{utcDate:'2027-01-01',buildCycleStart:'2026-12-30',buildCycleEnd:'2027-01-30'});
 for(const key of Object.keys(e.usage.values))e.usage.values[key]=0;
 Object.assign(e.forecast,{workersRequests:1000,doRequests:2000,doDurationGBSeconds:11059.2,sqlRowsRead:10000,sqlRowsWritten:8000,observabilityIngestBytes:1000000,sqlStorageBytes:1000000,buildMinutes:10});
 return e;
};
const review=(e=full(),context=ctx,n=now)=>reviewAccountEvidence(context,e,n);
test('complete fresh evidence reports quota and warnings, never account verified or deploy permission',()=>{
 const e=full(),r=review(e);
 assert.equal(r.status,'manual-review-required');assert.deepEqual(r.blockers,[]);assert.equal(r.accountVerified,false);assert.equal(r.canDeploy,false);assert.equal(r.forecastGuaranteed,false);
 assert.equal(r.quota.length,10);assert.equal(r.quota.find(x=>x.metric==='doDurationGBSeconds').state,'warning');
 assert.equal(r.quota.find(x=>x.metric==='workerCount').projected,1);assert.equal(r.quota.find(x=>x.metric==='cronCount').projected,1);
 assert.ok(r.warnings.includes('QUOTA_AT_LEAST_80_PERCENT:doDurationGBSeconds'));
 for(const privateValue of [e.account.clientAccountId,e.account.masterAccountId,e.repository.clientRepo])assert.ok(!JSON.stringify(r).includes(privateValue));
});
test('empty or unknown evidence, stale dates and wrong account period fail closed',()=>{
 const empty=review(accountEvidenceTemplate(ctx));assert.equal(empty.status,'blocked');assert.ok(empty.blockers.includes('QUOTA_UNKNOWN:workersRequests'));assert.ok(empty.blockers.includes('STALE_OR_MISSING_OBSERVATION'));
 for(const instant of ['2026-12-31T23:59:59.000Z','2027-01-01T05:00:01.000Z','2027-01-01T00:00:00.000Z']){
  const e=full();e.observedAt=instant;
  const n=instant==='2027-01-01T00:00:00.000Z'?Date.parse('2027-01-01T08:00:00.000Z'):now;
  assert.ok(review(e,ctx,n).blockers.includes('STALE_OR_MISSING_OBSERVATION'));
 }
 const e=full();e.usage.dailyPeriod='unknown';e.usage.scope='unknown';e.usage.utcDate='2026-12-31';e.usage.buildCycleEnd='2027-01-01';
 const r=review(e);assert.ok(r.blockers.includes('USAGE_NOT_CURRENT_UTC_ACCOUNT_WIDE'));assert.ok(r.blockers.includes('BUILD_CYCLE_UNKNOWN_OR_STALE'));
});
test('paid, shared, existing Worker or namespace, mismatched Git, secrets and safeguards block',()=>{
 const e=full();
 Object.assign(e.account,{clientAccountId:e.account.masterAccountId,workersPlan:'paid',dedicatedAccount:false,paidServicesPresent:true,targetWorker:'exists',targetNamespace:'exists',workersDevReady:null});
 Object.assign(e.repository,{clientRepo:'citraekamedia/wa-cloudflare-engine',private:false,independent:false,autoDeployDisabled:false});
 Object.assign(e.safeguards,{noImportedSession:false,newSecretsPlanned:false,limitsRechecked:false});
 e.inventoryDigest='d'.repeat(64);
 const r=review(e);
 for(const code of ['SOURCE_OR_CONFIG_MISMATCH','ACCOUNT_NOT_DISTINCT','WORKERS_FREE_NOT_CONFIRMED','ACCOUNT_OWNERSHIP_OR_ISOLATION_PENDING','PAID_RESOURCES_NOT_EXCLUDED','TARGET_NOT_CONFIRMED_NEW','WORKERS_DEV_PENDING','REPOSITORY_ORIGIN_MISMATCH','PRIVATE_INDEPENDENT_REPO_OR_AUTO_DEPLOY_PENDING','SECRET_OR_SESSION_ISOLATION_PENDING','ACCOUNT_LIMITS_NOT_RECHECKED'])assert.ok(r.blockers.includes(code),code);
 assert.equal(r.canDeploy,false);
 for(const origin of [null,'invalid','other/client'])assert.ok(review(full(),{...ctx,origin}).blockers.includes('REPOSITORY_ORIGIN_MISMATCH'));
});
test('each quota uses its own period, exact limits block, threshold warning and zero forecast guard',()=>{
 for(const [k,limit] of Object.entries(FREE_LIMITS)){
  const e=full();const planned=k==='workerCount'||k==='cronCount'?1:e.forecast[k];
  e.usage.values[k]=limit-planned;
  const r=review(e);assert.ok(r.blockers.includes('QUOTA_NO_HEADROOM:'+k),k);assert.equal(r.quota.find(x=>x.metric===k).remaining,0);
 }
 const e=full();e.usage.values.workersRequests=79000;e.forecast.observabilityIngestBytes=0;
 const r=review(e);assert.ok(r.warnings.includes('QUOTA_AT_LEAST_80_PERCENT:workersRequests'));assert.ok(r.blockers.includes('FORECAST_ZERO_FOR_ACTIVE_INSTALL:observabilityIngestBytes'));
 assert.equal(FREE_LIMITS.observabilityIngestBytes,500000000);assert.equal(FREE_LIMITS.sqlStorageBytes,5000000000);
});
test('malformed inputs including extra credential fields and wrong units are rejected',()=>{
 for(const alter of [e=>e.account.API_TOKEN='synthetic',e=>e.canDeploy=true,e=>e.usage.values.workersRequests='83k',e=>e.usage.values.sqlRowsWritten=-1,e=>e.usage.values.observabilityIngestBytes=0.1,e=>e.forecast.doRequests=Infinity,e=>e.observedAt='2027-02-30T00:00:00.000Z',e=>e.usage.dailyPeriod='last-24h',e=>e.repository.clientRepo='https://github.com/owner/repo',e=>e.account.clientAccountId='token',e=>e.usage.values.events=10]){
  const e=full();alter(e);assert.throws(()=>review(e));
 }
});
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const git=(root,...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']});
function fixture(t,dedicated=true){
 const parent=realpathSync(mkdtempSync(join(tmpdir(),'wa-account-')));t.after(()=>rmSync(parent,{recursive:true,force:true}));
 const root=join(parent,'source');mkdirSync(root);
 const config=dedicated?createClientSetup(reviewedMasterConfig(),'test',{name:'Asisten Uji',owner:'Toko Uji',mark:'TU'}):reviewedMasterConfig();
 const sources={'wrangler.jsonc':JSON.stringify(config),'package.json':read('package.json'),'package-lock.json':read('package-lock.json'),'.node-version':read('.node-version'),'.dev.vars.example':read('.dev.vars.example')};
 sources['scripts/client-distribution-files.json']=JSON.stringify([...Object.keys(sources),'scripts/client-distribution-files.json'].sort());
 for(const [p,c] of Object.entries(sources)){const path=join(root,p);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,c)}
 git(root,'init','-q');git(root,'config','user.name','Synthetic Test');git(root,'config','user.email','ci@example.invalid');git(root,'config','core.autocrlf','false');git(root,'add','-A');git(root,'-c','commit.gpgsign=false','commit','-qm','Synthetic test only');
 return {parent,root};
}
test('local runner binds reviewed dedicated source and origin, reads external evidence without outputting identifiers',t=>{
 const {parent,root}=fixture(t);
 assert.equal(inspectOrigin(root),null);
 git(root,'remote','add','origin','https://github.com/synthetic-owner/client-test.git');
 const context=dedicatedAccountContext(root);assert.equal(context.origin,ctx.origin);
 const template=runAccountReview(['--template'],root,()=>{});assert.equal(template.sourceCommit,context.sourceCommit);assert.equal(template.account.clientAccountId,null);
 const e=full(context),path=join(parent,'evidence.json');writeFileSync(path,JSON.stringify(e));
 const original=readFileSync(path,'utf8'),logs=[];
 const result=runAccountReview(['--review',path],root,x=>logs.push(x),now);
 assert.equal(result.status,'manual-review-required');assert.equal(result.canDeploy,false);assert.ok(!logs.join('').includes(e.account.clientAccountId));
 assert.equal(readFileSync(path,'utf8'),original);
 const inside=join(root,'evidence.json');writeFileSync(inside,original);assert.throws(()=>runAccountReview(['--review',inside],root,()=>{},now));
 const linked=join(parent,'linked.json');symlinkSync(path,linked);assert.throws(()=>runAccountReview(['--review',linked],root,()=>{},now));
 git(root,'remote','set-url','--push','origin','https://github.com/citraekamedia/wa-cloudflare-engine.git');
 assert.equal(inspectOrigin(root),'invalid');assert.equal(runAccountReview(['--review',path],root,()=>{},now).status,'blocked');
 git(root,'remote','set-url','--push','origin','https://user:synthetic@github.com/synthetic-owner/client-test.git');
 assert.equal(inspectOrigin(root),'invalid');
 writeFileSync(join(root,'wrangler.jsonc'),'{}');assert.throws(()=>dedicatedAccountContext(root));
});
test('master and deploy/apply modes are rejected',t=>{
 const {root}=fixture(t,false);
 assert.throws(()=>runAccountReview(['--template'],root,()=>{}));
 assert.throws(()=>runAccountReview(['--deploy'],root,()=>{}));
 assert.throws(()=>runAccountReview(['--review','relative.json'],root,()=>{}));
});
