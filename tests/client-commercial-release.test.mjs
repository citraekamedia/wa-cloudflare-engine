import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,realpathSync,symlinkSync,chmodSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {generateKeyPairSync} from 'node:crypto';
import {reviewedMasterConfig} from '../scripts/client-preflight.mjs';
import {prepareClientPackage,writeClientPackage} from '../scripts/client-package.mjs';
import {createClientArchive,verifyClientArchive,decodeReviewZip,encodeReviewZip} from '../scripts/client-archive.mjs';
import {licenseInventory} from '../scripts/client-license-inventory.mjs';
import {runSbom,buildCommercialMetadata,verifyCommercialMetadata,sha256,jsonBytes,packageName,SBOM_PATH,NOTICES_PATH} from '../scripts/client-sbom.mjs';
import {collectNotices,verifyNoticeReport,runNotices} from '../scripts/client-notices.mjs';
import {publicFingerprint,signCommercialReview,verifyCommercialReview,runCommercialSignature} from '../scripts/client-commercial-release.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const lock=read('package-lock.json'),inv=licenseInventory(JSON.parse(lock));
const docs=['docs/CLIENT-QUICKSTART.md','docs/CLIENT-ACCOUNT-REVIEW.md','docs/CLIENT-USER-GUIDE.md','docs/CLIENT-SUPPORT-SOP.md','docs/CLIENT-HANDOVER.md','docs/CLIENT-DISTRIBUTION.md','docs/CLIENT-DEPENDENCY-INVENTORY.json','docs/BAILEYS-LICENSE.txt','docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md','docs/CLIENT-FINAL-REVIEW.md','docs/CLIENT-COMMERCIAL-HARDENING.md','docs/CLIENT-COMMERCIAL-LICENSE.md',SBOM_PATH,NOTICES_PATH,'docs/CLIENT-LICENSE-READINESS.md','docs/CLIENT-UPSTREAM-LICENSE-EVIDENCE.json','docs/CLIENT-NATIVE-SBOM.cdx.json','docs/CLIENT-UPSTREAM-NOTICES.md',...JSON.parse(read('docs/CLIENT-UPSTREAM-LICENSE-EVIDENCE.json')).legalFiles.map(x=>x.file)];
function tmp(t){const p=realpathSync(mkdtempSync(join(tmpdir(),'wa-sign-')));t.after(()=>rmSync(p,{recursive:true,force:true}));return p}
function put(path,bytes){mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes)}
function syntheticInstall(root){
 for(const e of inv.entries.filter(e=>!e.optional)){
  const dir=join(root,e.path);put(join(dir,'package.json'),JSON.stringify({name:packageName(e.path),version:e.version,license:e.license}));
  put(join(dir,'LICENSE'),'Synthetic legal text for '+e.path+'\n');
 }
}
function fixture(t){
 const parent=tmp(t),root=join(parent,'master');mkdirSync(root);
 const src={'.dev.vars.example':read('.dev.vars.example'),'.node-version':read('.node-version'),'README.md':'Synthetic private fixture','package.json':read('package.json'),'package-lock.json':lock,'src/example.ts':'export const value=1;','wrangler.jsonc':JSON.stringify(reviewedMasterConfig(),null,2)+'\n'};
 for(const p of docs)src[p]=read(p);
 src['scripts/client-distribution-files.json']=JSON.stringify([...Object.keys(src),'scripts/client-distribution-files.json'].sort(),null,2)+'\n';
 for(const [p,b] of Object.entries(src))put(join(root,p),b);
 const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']});
 git('init','-q');git('config','user.name','Synthetic');git('config','user.email','ci@example.invalid');git('add','-A');git('-c','commit.gpgsign=false','commit','-qm','Synthetic');
 const draft=join(parent,'draft'),zip=join(parent,'review.zip');
 writeClientPackage(prepareClientPackage({slug:'sample',branding:{name:'Asisten Uji',owner:'Toko Uji',mark:'TU'}},root),draft);
 const a=createClientArchive(draft,zip,root);
 // Use a separate synthetic install to avoid any untracked-file interference in master.
 const installed=join(parent,'installed');mkdirSync(installed);syntheticInstall(installed);
 const report=collectNotices(installed,lock),noticeBytes=jsonBytes(report);
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),privatePem=privateKey.export({type:'pkcs8',format:'pem'}),publicPem=publicKey.export({type:'spki',format:'pem'}),expectedFingerprint=publicFingerprint(publicKey);
 return {parent,root,zip,a,noticeBytes,privatePem,publicPem,expectedFingerprint,installed,git};
}
test('SBOM is deterministic, complete for npm lock entries only, incomplete overall',()=>{
 const a=buildCommercialMetadata(lock,read('docs/BAILEYS-LICENSE.txt'),read('docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md')),b=JSON.parse(a.sbom);
 assert.equal(b.bomFormat,'CycloneDX');assert.equal(b.specVersion,'1.6');assert.equal(b.components.length,inv.entryCount);assert.equal(b.compositions[0].aggregate,'incomplete');
 assert.equal(new Set(b.components.map(c=>c['bom-ref'])).size,inv.entryCount);
 for(const c of b.components){assert.match(c.hashes[0].content,/^[a-f0-9]{128}$/);assert.match(c.purl,/^pkg:npm\//)}
 assert.equal(runSbom(['--check'],undefined,()=>{}).sbomEntries,inv.entryCount);
 const map=new Map([['package-lock.json',lock],['docs/BAILEYS-LICENSE.txt',read('docs/BAILEYS-LICENSE.txt')],['docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md',read('docs/BAILEYS-CORE-THIRD-PARTY-LICENSES.md')],[SBOM_PATH,a.sbom],[NOTICES_PATH,a.notices]]);
 assert.equal(verifyCommercialMetadata(map).sbomSha256,sha256(a.sbom));map.set(NOTICES_PATH,Buffer.from('forged'));assert.throws(()=>verifyCommercialMetadata(map));
});
test('actual notice collection records optional omissions, legal byte hashes, missing and metadata gaps',t=>{
 const root=tmp(t);put(join(root,'package-lock.json'),lock);syntheticInstall(root);
 const report=collectNotices(root,lock);assert.equal(report.summary.missingRequired,0);assert.ok(report.summary.notInstalledOptional>0);
 const e=report.entries.find(e=>e.status==='installed');assert.ok(e.files[0].base64);assert.equal(e.files[0].sha256,sha256(Buffer.from(e.files[0].base64,'base64')));
 const forged=structuredClone(report);forged.entries.find(e=>e.files.length).files[0].base64='AAAA';assert.throws(()=>verifyNoticeReport(jsonBytes(forged),lock));
 const missing=inv.entries.find(e=>!e.optional);rmSync(join(root,missing.path,'LICENSE'));const report2=collectNotices(root,lock);assert.ok(report2.summary.missingLegalText>0);assert.ok(verifyNoticeReport(jsonBytes(report2),lock).gaps.missingLegalText.includes(missing.path));
 const file=join(root,missing.path,'LICENSE');symlinkSync(join(root,'package-lock.json'),file);assert.throws(()=>collectNotices(root,lock));rmSync(file);
 const parent=tmp(t),out=join(parent,'review.json');runNotices(['--collect',out],root,()=>{});assert.equal(runNotices(['--verify',out],root,()=>{}).missingRequired,0);assert.throws(()=>runNotices(['--collect',out],root,()=>{}));
 assert.throws(()=>runNotices(['--collect',join(root,'unsafe.json')],root,()=>{}));
});
test('Ed25519 detached signature binds exact ZIP, identity, notices and independent fingerprint',t=>{
 const f=fixture(t),{root,zip:archivePath,a,noticeBytes,privatePem,publicPem,expectedFingerprint}=f;
 const manifestBytes=signCommercialReview({root,archivePath,archiveSha256:a.archiveSha256,noticeBytes,privatePem,expectedFingerprint});
 const args={archivePath,noticeBytes,manifestBytes,publicPem,expectedFingerprint};
 const proof=verifyCommercialReview(args);assert.equal(proof.signatureVerified,true);assert.equal(proof.commercialClearance,false);assert.equal(proof.canDeploy,false);assert.equal(proof.sourceMatchedMaster,false);assert.equal(proof.sbomSha256,a.sbomSha256);assert.equal(proof.noticeReportSha256,sha256(noticeBytes));assert.equal(proof.masterCommit,a.sourceCommit);
 const other=generateKeyPairSync('ed25519').publicKey;assert.throws(()=>verifyCommercialReview({...args,publicPem:other.export({type:'spki',format:'pem'})}));
 assert.throws(()=>verifyCommercialReview({...args,expectedFingerprint:'a'.repeat(64)}));
 for(const k of ['workerName','masterCommit','archiveSha256','sbomSha256','noticesIndexSha256','nativeSbomSha256','upstreamEvidenceSha256','upstreamNoticesSha256','noticeReportSha256','version']){
  const m=JSON.parse(manifestBytes);m[k]=k==='version'?'0.9.8':k==='workerName'?'wa-client-other':k==='masterCommit'?'b'.repeat(40):'b'.repeat(64);
  assert.throws(()=>verifyCommercialReview({...args,manifestBytes:jsonBytes(m)}),undefined,k);
 }
 const tamper=join(f.parent,'tamper.zip');writeFileSync(tamper,Buffer.concat([readFileSync(archivePath),Buffer.from('extra')]));assert.throws(()=>verifyCommercialReview({...args,archivePath:tamper}));
 const changed=JSON.parse(noticeBytes);changed.entries.find(e=>e.files.length).files[0].sha256='f'.repeat(64);assert.throws(()=>verifyCommercialReview({...args,noticeBytes:jsonBytes(changed)}));
 f.git('commit','--allow-empty','-qm','new head');assert.throws(()=>signCommercialReview({root,archivePath,archiveSha256:a.archiveSha256,noticeBytes,privatePem,expectedFingerprint}));
});
test('signature CLI uses new external files only, refuses insecure key mode/symlink and does not overwrite',t=>{
 const f=fixture(t),n=join(f.parent,'notices.json'),k=join(f.parent,'key.pem'),pub=join(f.parent,'public.pem'),m=join(f.parent,'signature.json');
 writeFileSync(n,f.noticeBytes);writeFileSync(k,f.privatePem,{mode:0o600});writeFileSync(pub,f.publicPem);
 const args=['--sign',f.zip,f.a.archiveSha256,n,k,f.expectedFingerprint,m];
 if(process.platform!=='win32'){chmodSync(k,0o644);assert.throws(()=>runCommercialSignature(args,f.root,()=>{}));chmodSync(k,0o600)}
 assert.equal(runCommercialSignature(args,f.root,()=>{}).sourceMatchedMaster,true);assert.throws(()=>runCommercialSignature(args,f.root,()=>{}));
 assert.equal(runCommercialSignature(['--verify',f.zip,n,m,pub,f.expectedFingerprint],f.root,()=>{}).signatureVerified,true);
 const alias=join(f.parent,'alias.pem');symlinkSync(k,alias);assert.throws(()=>runCommercialSignature([...args.slice(0,4),alias,f.expectedFingerprint,join(f.parent,'another.json')],f.root,()=>{}));
});
