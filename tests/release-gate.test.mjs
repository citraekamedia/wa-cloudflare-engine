import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,mkdirSync,symlinkSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {validateTrackedInventory,validateDependencyLock,validateSecretExample,releaseChecklist,buildInventory,inspectBundle} from '../scripts/release-gate.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const stage=(paths,mode='100644')=>paths.map(p=>mode+' '+'a'.repeat(40)+' 0\t'+p+'\0').join('');
test('distribution allowlist rejects unreviewed files, credentials, traversal, submodules and symlinks',()=>{
 const list=['.dev.vars.example','README.md','src/qrcode.d.ts'];
 assert.equal(validateTrackedInventory(list,stage(list)),true);
 for(const bad of ['.dev.vars','src/../private.ts','docs/backup.zip','docs/.env','docs/secrets.json','scripts/private.pem','extra.txt']){
  const next=[...list,bad].sort();assert.throws(()=>validateTrackedInventory(next,stage(next)));
 }
 assert.throws(()=>validateTrackedInventory(list,stage([...list,'docs/extra.md'])));
 assert.throws(()=>validateTrackedInventory(list,stage(list,'120000')));
 assert.throws(()=>validateTrackedInventory(list,stage(list,'160000')));
});
test('dependency lock matches pinned package Node and trusted registry with SHA512 integrity',()=>{
 const pkg=read('../package.json'),lock=read('../package-lock.json');
 assert.equal(validateDependencyLock(pkg,lock,'24.24.0'),true);
 assert.throws(()=>validateDependencyLock(pkg,lock,'22.0.0'));
 const k=Object.keys(lock.packages).find(k=>k);
 for(const patch of [{integrity:'sha1-untrusted'},{resolved:'https://untrusted.example/a.tgz'},{link:true}]){
  const bad=structuredClone(lock);Object.assign(bad.packages[k],patch);assert.throws(()=>validateDependencyLock(pkg,bad,'24.24.0'));
 }
 assert.throws(()=>validateDependencyLock({...pkg,scripts:{...pkg.scripts,build:'wrangler deploy'}},lock,'24.24.0'));
});
test('secret sample must remain empty and checklist cannot authorize release even if all evidence is reported',()=>{
 const example=readFileSync(new URL('../.dev.vars.example',import.meta.url),'utf8');assert.equal(validateSecretExample(example),true);
 assert.throws(()=>validateSecretExample(example.replace('API_TOKEN=','API_TOKEN=synthetic')));
 const commit='a'.repeat(40),pending=releaseChecklist(commit);
 assert.equal(pending.blockers.length,7);assert.equal(pending.canDeploy,false);
 const evidence={commit,ci:'success',buildCheck:'success',freePlan:true,licenses:true,liveSmoke:true,observation72h:true,rollback:true};
 const reported=releaseChecklist(commit,evidence);assert.equal(reported.blockers.length,0);assert.equal(reported.reportedEvidence,true);assert.equal(reported.manualApprovalRequired,true);assert.equal(reported.canDeploy,false);assert.equal(reported.canPublish,false);assert.equal(reported.canRollback,false);
 assert.equal(releaseChecklist(commit,{...evidence,buildCheck:'failure'}).blockers.length,1);
 assert.throws(()=>releaseChecklist(commit,{...evidence,commit:'b'.repeat(40)}));
 assert.throws(()=>releaseChecklist(commit,{...evidence,canDeploy:true}));
});
test('inventory fingerprints only reviewed files and rejects symlink content',t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'wa-inventory-')));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const list=['README.md'];writeFileSync(join(root,'README.md'),'candidate');writeFileSync(join(root,'.dev.vars'),'synthetic secret');
 const first=buildInventory(root,list,stage(list));assert.equal(first.files.length,1);assert.equal(first.files[0].path,'README.md');
 writeFileSync(join(root,'.dev.vars'),'different synthetic secret');assert.equal(buildInventory(root,list,stage(list)).digest,first.digest);
 writeFileSync(join(root,'README.md'),'changed');assert.notEqual(buildInventory(root,list,stage(list)).digest,first.digest);
 rmSync(join(root,'README.md'));symlinkSync(join(root,'.dev.vars'),join(root,'README.md'));assert.throws(()=>buildInventory(root,list,stage(list)));
});
test('dry-run bundle checks expected modules and internal compressed regression budget',t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'wa-bundle-')));t.after(()=>rmSync(root,{recursive:true,force:true}));mkdirSync(join(root,'dist'));
 assert.throws(()=>inspectBundle(root));writeFileSync(join(root,'dist','index.js'),'export default {};');writeFileSync(join(root,'dist','abc-nosimd.wasm'),Buffer.from('synthetic wasm'));
 assert.ok(inspectBundle(root).gzipBytes>0);writeFileSync(join(root,'dist','index.js'),randomBytes(3*1024*1024));assert.throws(()=>inspectBundle(root),/budget/);
});
