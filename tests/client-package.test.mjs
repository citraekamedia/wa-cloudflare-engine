import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,readdirSync,rmSync,writeFileSync,existsSync,symlinkSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {reviewedMasterConfig,validateDedicatedConfig} from '../scripts/client-preflight.mjs';
import {runGate} from '../scripts/release-gate.mjs';
import {prepareClientPackage,writeClientPackage,runClientPackage} from '../scripts/client-package.mjs';
import {verifyClientPackage} from '../scripts/client-package-verify.mjs';
import {runDedicatedWizard,reviewClientDraft,planDedicatedInstall,parseOnboardArgs} from '../scripts/client-onboard.mjs';
const config=reviewedMasterConfig(),branding={name:'Asisten Uji',owner:'Toko Uji',mark:'TU'};
const options={slug:'sample',branding};
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const hash=b=>createHash('sha256').update(b).digest('hex');
const git=(root,...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']});
function init(root){
 git(root,'init','-q');git(root,'config','user.name','Synthetic Test');git(root,'config','user.email','test@example.invalid');
 git(root,'config','core.autocrlf','false');git(root,'add','-A');git(root,'-c','commit.gpgsign=false','commit','-qm','Synthetic test only');
}
function fixture(t){
 const parent=realpathSync(mkdtempSync(join(tmpdir(),'wa-package-')));t.after(()=>rmSync(parent,{recursive:true,force:true}));
 const root=join(parent,'master');mkdirSync(root);
 const source={'.dev.vars.example':read('.dev.vars.example'),'.node-version':read('.node-version'),'README.md':'master-only README secret sentinel',
  'docs/AUDIT.md':'master operational sentinel','docs/CLIENT-QUICKSTART.md':read('docs/CLIENT-QUICKSTART.md'),'docs/BAILEYS-LICENSE.txt':'synthetic upstream notice',
  'package.json':read('package.json'),'package-lock.json':read('package-lock.json'),'src/example.ts':'export const value=1;','wrangler.jsonc':JSON.stringify(config,null,2)+'\n'};
 source['scripts/client-distribution-files.json']=JSON.stringify([...Object.keys(source),'scripts/client-distribution-files.json'].sort(),null,2)+'\n';
 for(const [k,v] of Object.entries(source)){const file=join(root,k);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,v)}
 init(root);writeFileSync(join(root,'.dev.vars'),'API_TOKEN=synthetic-local-only');mkdirSync(join(root,'node_modules'));writeFileSync(join(root,'node_modules','local-data'),'synthetic dependency');
 return {parent,root};
}
test('preview is deterministic, committed-only, excludes operational docs and replaces master config',t=>{
 const {root,parent}=fixture(t);const first=prepareClientPackage(options,root),second=prepareClientPackage(options,root);
 assert.deepEqual(first.manifest,second.manifest);assert.equal(first.manifest.workerName,'wa-client-sample');
 assert.equal(first.manifest.canDeploy,false);assert.equal(first.manifest.canPublish,false);
 assert.equal(first.manifest.sourceCommit,git(root,'rev-parse','HEAD').toString().trim());
 assert.deepEqual(first.manifest.omittedMasterDocs,['docs/AUDIT.md']);
 assert.equal(validateDedicatedConfig(JSON.parse(first.files.get('wrangler.jsonc').toString())),true);
 assert.equal(JSON.parse(first.files.get('wrangler.jsonc')).vars.BRAND_NAME,'Asisten Uji');
 for(const path of ['.dev.vars','node_modules/local-data','docs/AUDIT.md','.git/config'])assert.equal(first.files.has(path),false);
 assert.doesNotMatch(first.files.get('README.md').toString(),/master-only README secret sentinel/);
 assert.ok(first.files.has('docs/BAILEYS-LICENSE.txt'));
 for(const item of first.manifest.files){const bytes=first.files.get(item.path);assert.equal(item.sha256,hash(bytes));assert.equal(item.bytes,bytes.length)}
 assert.deepEqual(readdirSync(parent),['master']);
 const log=[];const preview=runClientPackage(['--client','sample','Asisten Uji','Toko Uji','TU'],root,s=>log.push(JSON.parse(s)));
 assert.equal(preview.inventoryDigest,first.manifest.inventoryDigest);assert.equal(log[0].mode,'preview-only');
});
test('exclusive local draft has a dedicated default Worker, hashes and a fresh client gate without master history',t=>{
 const {root,parent}=fixture(t),target=join(parent,'draft'),plan=prepareClientPackage(options,root);
 assert.equal(writeClientPackage(plan,target),target);assert.equal(existsSync(join(target,'source','.git')),false);
 const manifest=JSON.parse(readFileSync(join(target,'client-package-manifest.json'),'utf8'));assert.deepEqual(manifest,plan.manifest);
 const client=join(target,'source');
 for(const item of manifest.files)assert.equal(hash(readFileSync(join(client,item.path))),item.sha256);
 assert.deepEqual(JSON.parse(readFileSync(join(client,'scripts/client-distribution-files.json'),'utf8')),manifest.files.map(x=>x.path));
 assert.throws(()=>writeClientPackage(plan,target),{code:'EEXIST'});
 assert.throws(()=>writeClientPackage(plan,join(root,'inside')),/di luar master/);
 assert.deepEqual(JSON.parse(readFileSync(join(root,'wrangler.jsonc'),'utf8')),config);
 init(client);const gate=runGate(['--check'],client,()=>{});
 assert.equal(gate.configKind,'dedicated');assert.equal(gate.canDeploy,false);
 assert.throws(()=>prepareClientPackage(options,client),/master/);
});
test('source drift, unsafe output, invalid slug and a modified plan fail closed',t=>{
 const {root,parent}=fixture(t);
 assert.throws(()=>prepareClientPackage({...options,slug:'../master'},root));
 assert.throws(()=>prepareClientPackage({...options,branding:{...branding,secret:'bad'}},root));
 const plan=prepareClientPackage(options,root);
 const existing=join(parent,'existing');mkdirSync(existing);writeFileSync(join(existing,'keep'),'keep');
 assert.throws(()=>writeClientPackage(plan,existing),{code:'EEXIST'});assert.equal(readFileSync(join(existing,'keep'),'utf8'),'keep');
 plan.files.set('README.md',Buffer.from('tampered'));const failed=join(parent,'incomplete');assert.throws(()=>writeClientPackage(plan,failed),/berubah/);assert.equal(existsSync(join(failed,'client-package-manifest.json')),false);
 writeFileSync(join(root,'src/example.ts'),'changed');assert.throws(()=>prepareClientPackage(options,root),/Tracked source/);
});

test('fresh draft verifier validates files, allowlist, manifest and dedicated baseline without authorizing deploy',t=>{
 const {root,parent}=fixture(t),target=join(parent,'verified');
 const plan=prepareClientPackage(options,root);writeClientPackage(plan,target);
 const result=verifyClientPackage(target);
 assert.equal(result.status,'integrity-pass-review-only');assert.equal(result.fileCount,plan.manifest.files.length);
 assert.equal(result.inventoryDigest,plan.manifest.inventoryDigest);assert.equal(result.signatureVerified,false);assert.equal(result.canDeploy,false);
 const source=join(target,'source');writeFileSync(join(source,'README.md'),'tampered');
 assert.throws(()=>verifyClientPackage(target));
});
test('fresh draft rejects untracked secrets, empty extra directories, symlinks and incomplete export',t=>{
 const {root,parent}=fixture(t),target=join(parent,'verified'),plan=prepareClientPackage(options,root);writeClientPackage(plan,target);
 const source=join(target,'source'),extra=join(source,'.dev.vars');
 writeFileSync(extra,'API_TOKEN=synthetic');assert.throws(()=>verifyClientPackage(target));rmSync(extra);
 mkdirSync(join(source,'extra'));assert.throws(()=>verifyClientPackage(target));rmSync(join(source,'extra'),{recursive:true});
 const path=join(source,'README.md');rmSync(path);symlinkSync(join(root,'README.md'),path);assert.throws(()=>verifyClientPackage(target));
 rmSync(join(target,'client-package-manifest.json'));assert.throws(()=>verifyClientPackage(target));
});
test('fresh draft rejects self-rehashed traversal, master configuration or claimed permission',t=>{
 const {root,parent}=fixture(t),plan=prepareClientPackage(options,root);
 const target=join(parent,'verified');writeClientPackage(plan,target);
 const manifestPath=join(target,'client-package-manifest.json'),manifest=structuredClone(plan.manifest);
 const rewrite=m=>writeFileSync(manifestPath,JSON.stringify(m));
 const invalid=structuredClone(manifest);invalid.files[0].path='../escape';invalid.inventoryDigest=hash(JSON.stringify(invalid.files));rewrite(invalid);
 assert.throws(()=>verifyClientPackage(target));
 rewrite({...manifest,canDeploy:true});assert.throws(()=>verifyClientPackage(target));
 const config=Buffer.from(JSON.stringify(reviewedMasterConfig()));writeFileSync(join(target,'source','wrangler.jsonc'),config);
 const item=manifest.files.find(f=>f.path==='wrangler.jsonc');item.bytes=config.length;item.sha256=hash(config);manifest.inventoryDigest=hash(JSON.stringify(manifest.files));rewrite(manifest);
 assert.throws(()=>verifyClientPackage(target));
});

function wizardAnswers(destination,confirmation='BUAT PAKET'){
 const inputs=['sample',branding.name,branding.owner,branding.mark,destination,confirmation];
 return async()=>inputs.shift();
}
test('dedicated onboarding previews then writes and verifies a complete local package with explicit consent',async t=>{
 const {root,parent}=fixture(t),target=join(parent,'onboarded'),logs=[];
 const result=await runDedicatedWizard(wizardAnswers(target),root,x=>logs.push(x));
 assert.equal(result.status,'draft-ready-review-only');assert.equal(verifyClientPackage(target).inventoryDigest,result.inventoryDigest);
 const preview=JSON.parse(logs[1]);assert.equal(preview.status,'preview-only');assert.equal(preview.inventoryDigest,result.inventoryDigest);assert.equal(preview.branding.name,branding.name);
 assert.equal(result.signatureVerified,false);assert.equal(result.accountVerified,false);assert.equal(result.canDeploy,false);assert.equal(result.canPublish,false);
 const review=reviewClientDraft(target,root,()=>{});assert.equal(review.integrity.inventoryDigest,result.inventoryDigest);assert.equal(review.realSecretsChecked,false);
 const client=planDedicatedInstall(join(target,'source'),()=>{});assert.equal(client.integrity,null);assert.equal(client.checks.dependencyLock,'pass');assert.equal(client.branding.owner,branding.owner);
 assert.equal(client.steps.find(x=>x.id==='gate').state,'blocked');assert.equal(client.canDeploy,false);
 assert.equal(existsSync(join(target,'source','.git')),false);assert.deepEqual(JSON.parse(readFileSync(join(root,'wrangler.jsonc'))),config);
});
test('onboarding cancellation, invalid output, overwrite and dedicated-as-master are rejected without writes',async t=>{
 const {root,parent}=fixture(t),target=join(parent,'cancelled');
 assert.equal((await runDedicatedWizard(wizardAnswers(target,'batal'),root,()=>{})).status,'cancelled');assert.equal(existsSync(target),false);
 await assert.rejects(runDedicatedWizard(wizardAnswers('relative-draft'),root,()=>{}));await assert.rejects(runDedicatedWizard(wizardAnswers(join(root,'inside')),root,()=>{}));
 const existing=join(parent,'existing');mkdirSync(existing);writeFileSync(join(existing,'keep'),'keep');
 await assert.rejects(runDedicatedWizard(wizardAnswers(existing),root,()=>{}),{code:'EEXIST'});assert.equal(readFileSync(join(existing,'keep'),'utf8'),'keep');
 const linked=join(parent,'linked');symlinkSync(join(parent,'missing'),linked);await assert.rejects(runDedicatedWizard(wizardAnswers(linked),root,()=>{}),{code:'EEXIST'});
 const client=join(parent,'client');writeClientPackage(prepareClientPackage(options,root),client);
 await assert.rejects(runDedicatedWizard(wizardAnswers(join(parent,'nested')),join(client,'source'),()=>{}));assert.throws(()=>planDedicatedInstall(root,()=>{}));
 assert.throws(()=>reviewClientDraft(client,join(client,'source'),()=>{}));
});
test('onboarding refuses source change during approval, stale draft review and altered configuration',async t=>{
 const {root,parent}=fixture(t),target=join(parent,'stale'),ask=wizardAnswers(target);
 await assert.rejects(runDedicatedWizard(async q=>{
  if(q.startsWith('Ketik')){writeFileSync(join(root,'src/example.ts'),'changed during approval');git(root,'add','src/example.ts');git(root,'-c','commit.gpgsign=false','commit','-qm','Synthetic change during confirmation')}
  return ask(q);
 },root,()=>{}));assert.equal(existsSync(target),false);
 // Fresh independent fixture for integrity tests.
 const second=fixture(t),draft=join(second.parent,'review'),plan=prepareClientPackage(options,second.root);writeClientPackage(plan,draft);
 writeFileSync(join(draft,'source','README.md'),'modified');assert.throws(()=>reviewClientDraft(draft,second.root,()=>{}));
 const cfgPath=join(draft,'source','wrangler.jsonc'),cfg=JSON.parse(readFileSync(cfgPath));cfg.account_id='synthetic-foreign';writeFileSync(cfgPath,JSON.stringify(cfg));assert.throws(()=>planDedicatedInstall(join(draft,'source'),()=>{}));
});
test('onboarding CLI supports explicit local modes only',()=>{
 assert.deepEqual(parseOnboardArgs([]),{mode:'create'});assert.deepEqual(parseOnboardArgs(['--create']),{mode:'create'});
 assert.deepEqual(parseOnboardArgs(['--plan']),{mode:'plan'});assert.deepEqual(parseOnboardArgs(['--review',join(tmpdir(),'draft')]),{mode:'review',destination:join(tmpdir(),'draft')});
 for(const args of [['--deploy'],['--apply'],['--plan','extra'],['--review','relative'],['--create','token']])assert.throws(()=>parseOnboardArgs(args));
});
