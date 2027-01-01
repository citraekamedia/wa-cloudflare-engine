import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,realpathSync,existsSync,symlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {reviewedMasterConfig} from '../scripts/client-preflight.mjs';
import {prepareClientPackage,writeClientPackage} from '../scripts/client-package.mjs';
import {verifyClientPackage,loadVerifiedClientPackage} from '../scripts/client-package-verify.mjs';
import {createClientArchive,verifyClientArchive,extractClientArchive,encodeReviewZip,decodeReviewZip,runClientArchive} from '../scripts/client-archive.mjs';
import {licenseInventory,verifyLicenseInventory,runLicenseInventory} from '../scripts/client-license-inventory.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const hash=b=>createHash('sha256').update(b).digest('hex');
const options={slug:'sample',branding:{name:'Asisten Uji',owner:'Toko Uji',mark:'TU'}};
const docs=['docs/CLIENT-QUICKSTART.md','docs/CLIENT-ACCOUNT-REVIEW.md','docs/CLIENT-USER-GUIDE.md','docs/CLIENT-SUPPORT-SOP.md','docs/CLIENT-HANDOVER.md','docs/CLIENT-DISTRIBUTION.md','docs/CLIENT-DEPENDENCY-INVENTORY.json','docs/BAILEYS-LICENSE.txt','docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md','docs/CLIENT-FINAL-REVIEW.md','docs/CLIENT-COMMERCIAL-HARDENING.md','docs/CLIENT-COMMERCIAL-LICENSE.md','docs/CLIENT-SBOM.cdx.json','docs/THIRD-PARTY-NOTICES.md','docs/CLIENT-LICENSE-READINESS.md','docs/CLIENT-UPSTREAM-LICENSE-EVIDENCE.json','docs/CLIENT-NATIVE-SBOM.cdx.json','docs/CLIENT-UPSTREAM-NOTICES.md',...JSON.parse(read('docs/CLIENT-UPSTREAM-LICENSE-EVIDENCE.json')).legalFiles.map(x=>x.file)];
const git=(root,...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']});
function fixture(t){
 const parent=realpathSync(mkdtempSync(join(tmpdir(),'wa-zip-')));t.after(()=>rmSync(parent,{recursive:true,force:true}));
 const root=join(parent,'master');mkdirSync(root);
 const source={'.dev.vars.example':read('.dev.vars.example'),'.node-version':read('.node-version'),'README.md':'master-only sentinel',
  'package.json':read('package.json'),'package-lock.json':read('package-lock.json'),'src/example.ts':'export const value=1;','wrangler.jsonc':JSON.stringify(reviewedMasterConfig(),null,2)+'\n',
  'docs/AUDIT.md':'master operational sentinel'};
 for(const path of docs)source[path]=read(path);
 source['scripts/client-distribution-files.json']=JSON.stringify([...Object.keys(source),'scripts/client-distribution-files.json'].sort(),null,2)+'\n';
 for(const [path,value] of Object.entries(source)){const file=join(root,path);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,value)}
 git(root,'init','-q');git(root,'config','user.name','Synthetic Test');git(root,'config','user.email','test@example.invalid');git(root,'config','core.autocrlf','false');git(root,'add','-A');git(root,'-c','commit.gpgsign=false','commit','-qm','Synthetic test only');
 writeFileSync(join(root,'.dev.vars'),'API_TOKEN=synthetic-local-only');
 const target=join(parent,'draft');writeClientPackage(prepareClientPackage(options,root),target);
 return {parent,root,target};
}
test('license inventory matches pinned lock metadata without commercial clearance; unknown and LGPL flags explicit',()=>{
 const lock=JSON.parse(read('package-lock.json')),expected=JSON.parse(read('docs/CLIENT-DEPENDENCY-INVENTORY.json'));
 const report=verifyLicenseInventory(lock,expected);
 assert.equal(report.entryCount,Object.keys(lock.packages).length-1);assert.equal(report.rootLicense,'UNLICENSED');
 assert.equal(report.reviewFlags.commercialClearance,false);assert.equal(report.reviewFlags.manualReviewRequired,true);
 assert.ok(report.reviewFlags.mentionsLGPL>0);assert.equal(runLicenseInventory(['--check'],undefined,()=>{}).entryCount,report.entryCount);
 const local=structuredClone(lock),entry=Object.keys(local.packages).find(p=>p);delete local.packages[entry].license;
 assert.equal(licenseInventory(local).reviewFlags.unknown,report.reviewFlags.unknown+1);
 assert.throws(()=>verifyLicenseInventory(local,expected));
 assert.throws(()=>runLicenseInventory(['--approve']));
});
test('archive deterministic, matches reviewed HEAD, preserves docs and extracts exclusively with digest',t=>{
 const {parent,root,target}=fixture(t),one=join(parent,'one.zip'),two=join(parent,'two.zip'),dest=join(parent,'extracted');
 const result=createClientArchive(target,one,root),second=createClientArchive(target,two,root);
 assert.equal(result.status,'zip-draft-written-review-only');assert.equal(result.sourceMatchedMaster,true);
 assert.equal(result.signatureVerified,false);assert.equal(result.canDeploy,false);assert.equal(result.canPublish,false);
 assert.equal(result.archiveSha256,second.archiveSha256);assert.deepEqual(readFileSync(one),readFileSync(two));
 const map=decodeReviewZip(readFileSync(one));assert.ok(map.has('client-package-manifest.json'));
 for(const p of docs)assert.ok(map.has('source/'+p));
 for(const p of ['source/.dev.vars','source/.git/config','source/docs/AUDIT.md','source/node_modules/example'])assert.equal(map.has(p),false);
 const checked=verifyClientArchive(one,result.archiveSha256);assert.equal(checked.expectedDigestMatched,true);assert.equal(checked.sourceMatchedMaster,false);
 assert.equal(verifyClientArchive(one).expectedDigestMatched,null);assert.throws(()=>verifyClientArchive(one,'0'.repeat(64)));
 assert.equal(extractClientArchive(one,dest,result.archiveSha256,root).status,'zip-extracted-review-only');
 assert.equal(verifyClientPackage(dest).inventoryDigest,verifyClientPackage(target).inventoryDigest);
 assert.equal(existsSync(join(dest,'source','.git')),false);assert.throws(()=>extractClientArchive(one,dest,result.archiveSha256,root),{code:'EEXIST'});
 assert.throws(()=>createClientArchive(target,one,root),{code:'EEXIST'});assert.throws(()=>createClientArchive(target,join(target,'inside.zip'),root));
 assert.throws(()=>createClientArchive(target,join(root,'inside.zip'),root));
 assert.throws(()=>extractClientArchive(one,join(parent,'wrong'), '0'.repeat(64), root));assert.equal(existsSync(join(parent,'wrong')),false);
 assert.throws(()=>runClientArchive(['--deploy'],root,()=>{}));
});
test('rehashed draft and master change cannot become distribution archive',t=>{
 const {parent,root,target}=fixture(t),path=join(target,'source','src/example.ts'),mPath=join(target,'client-package-manifest.json');
 const m=JSON.parse(readFileSync(mPath,'utf8')),data=Buffer.from('export const value=2;');
 writeFileSync(path,data);const item=m.files.find(x=>x.path==='src/example.ts');item.bytes=data.length;item.sha256=hash(data);m.inventoryDigest=hash(JSON.stringify(m.files));
 writeFileSync(mPath,JSON.stringify(m,null,2)+'\n');
 assert.equal(verifyClientPackage(target).status,'integrity-pass-review-only');
 assert.throws(()=>createClientArchive(target,join(parent,'tampered.zip'),root));assert.equal(existsSync(join(parent,'tampered.zip')),false);
 const fresh=join(parent,'fresh');writeClientPackage(prepareClientPackage(options,root),fresh);
 writeFileSync(join(root,'src/example.ts'),'export const changed=3;');git(root,'add','src/example.ts');git(root,'-c','commit.gpgsign=false','commit','-qm','Synthetic changed master');
 assert.throws(()=>createClientArchive(fresh,join(parent,'stale.zip'),root));
});
test('ZIP validator rejects truncated, corrupted, ambiguous and noncanonical archives',t=>{
 const {parent,root,target}=fixture(t),path=join(parent,'valid.zip');createClientArchive(target,path,root);
 const original=readFileSync(path),map=decodeReviewZip(original);
 for(const bytes of [original.subarray(0,-1),Buffer.concat([original,Buffer.from('extra')]),Buffer.from(original),Buffer.from(original),Buffer.from(original)].map((b,i)=>{if(i===2)b.writeUInt16LE(8,8);if(i===3)b[30+Buffer.byteLength('client-package-manifest.json')]^=1;if(i===4)b[b.length-7]^=1;return b})){
  assert.throws(()=>decodeReviewZip(bytes));
 }
 for(const name of ['source/../outside','source/CON.txt','source/a.','source/README.md/../../x','source/Readme.md']){
  const bad=new Map(map);bad.set(name,Buffer.from('bad'));assert.throws(()=>encodeReviewZip(bad),undefined,name);
 }
 const extra=new Map(map);extra.set('source/.dev.vars',Buffer.from('API_TOKEN=synthetic'));const extraPath=join(parent,'extra.zip');writeFileSync(extraPath,encodeReviewZip(extra));assert.throws(()=>verifyClientArchive(extraPath));
 const linked=join(parent,'alias.zip');symlinkSync(path,linked);assert.throws(()=>verifyClientArchive(linked));
 const unsigned=new Map(map),manifest=JSON.parse(unsigned.get('client-package-manifest.json'));manifest.canPublish=true;unsigned.set('client-package-manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n'));const invalid=join(parent,'invalid.zip');writeFileSync(invalid,encodeReviewZip(unsigned));assert.throws(()=>verifyClientArchive(invalid));
});
