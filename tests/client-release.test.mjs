import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {dedicatedConfig} from '../scripts/client-preflight.mjs';
import {canonicalManifest,verifyRelease,reviewRelease,runReleaseReview} from '../scripts/client-release.mjs';

const master=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
const config=dedicatedConfig(master,'release-test');
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'wa-release-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const publicPem=publicKey.export({type:'spki',format:'pem'});
 const currentArtifact=join(dir,'current.bin'),targetArtifact=join(dir,'target.bin');
 writeFileSync(currentArtifact,'synthetic previous bytes');writeFileSync(targetArtifact,'synthetic candidate bytes');
 const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
 const signed=(payload)=>({...payload,signature:sign(null,canonicalManifest(payload),privateKey).toString('base64')});
 const base={schema:1,product:'wa-cloudflare-engine',version:'0.9.8',commit:'a'.repeat(40),channel:'stable',minFrom:'0.9.7',maxFrom:'0.9.8',storageEpoch:1,artifactBytes:readFileSync(currentArtifact).length,artifactSha256:sha(currentArtifact)};
 const next={...base,version:'0.9.9',commit:'b'.repeat(40),maxFrom:'0.9.8',artifactBytes:readFileSync(targetArtifact).length,artifactSha256:sha(targetArtifact)};
 const current=signed(base),target=signed(next);
 const opts={config,currentVersion:'0.9.8',selectedChannel:'stable',mode:'check',current,target,publicPem,currentArtifact,targetArtifact};
 return {dir,opts,base,next,signed,privateKey};
}
test('signed release uses canonical fields and independently trusted Ed25519 key',t=>{
 const {opts,next,signed,privateKey}=fixture(t);
 const verified=verifyRelease(opts.target,opts.publicPem,opts.targetArtifact);
 assert.equal(verified.commit,next.commit);assert.match(verified.keyFingerprint,/^[a-f0-9]{64}$/);
 assert.deepEqual(canonicalManifest(next),canonicalManifest(Object.fromEntries(Object.entries(next).reverse())));
 assert.throws(()=>verifyRelease({...opts.target,channel:'beta'},opts.publicPem,opts.targetArtifact),/Signature/);
 assert.throws(()=>verifyRelease({...opts.target,publicKey:opts.publicPem},opts.publicPem,opts.targetArtifact));
 assert.throws(()=>verifyRelease(opts.target,generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'}),opts.targetArtifact),/Signature/);
 assert.throws(()=>verifyRelease(opts.target,privateKey.export({type:'pkcs8',format:'pem'}),opts.targetArtifact));
 assert.throws(()=>verifyRelease(opts.target,generateKeyPairSync('x25519').publicKey.export({type:'spki',format:'pem'}),opts.targetArtifact));
 assert.throws(()=>canonicalManifest({...next,command:'deploy'}));
 assert.throws(()=>canonicalManifest({...next,version:'0.09.9'}));
 assert.throws(()=>canonicalManifest({...next,product:'other'}));
 assert.throws(()=>canonicalManifest({...next,artifactBytes:101*1024*1024}));
 assert.throws(()=>verifyRelease(signed({...next,artifactBytes:next.artifactBytes+1}),opts.publicPem,opts.targetArtifact),/Integritas/);
});
test('artifact bytes are checked and a tampered artifact is never accepted',t=>{
 const {opts}=fixture(t);
 const original=readFileSync(opts.targetArtifact);original[0]^=1;writeFileSync(opts.targetArtifact,original);
 assert.throws(()=>reviewRelease(opts),/Integritas/);
 assert.throws(()=>verifyRelease(opts.target,opts.publicPem,join(opts.targetArtifact,'missing')));
});
test('Stable rejects Beta, Beta explicitly accepts it, compatibility fails closed',t=>{
 const {opts,next,signed}=fixture(t);
 const plan=reviewRelease(opts);
 assert.equal(plan.relation,'upgrade');assert.equal(plan.signatureVerified,true);assert.equal(plan.artifactsVerified,true);
 assert.equal(plan.canDeploy,false);assert.equal(plan.canRollback,false);assert.equal(plan.liveVersionVerified,false);
 assert.match(plan.configFingerprint,/^[a-f0-9]{64}$/);
 const beta=signed({...next,channel:'beta'});
 assert.throws(()=>reviewRelease({...opts,target:beta}),/Stable/);
 assert.equal(reviewRelease({...opts,target:beta,selectedChannel:'beta'}).targetChannel,'beta');
 assert.throws(()=>reviewRelease({...opts,target:signed({...next,minFrom:'0.9.9',maxFrom:'0.9.9'})}),/rentang/);
 assert.throws(()=>reviewRelease({...opts,target:signed({...next,storageEpoch:2})}),/storage/);
 assert.throws(()=>reviewRelease({...opts,currentVersion:'0.9.7'}),/Versi paket/);
 assert.throws(()=>reviewRelease({...opts,config:master}));
 assert.throws(()=>reviewRelease({...opts,mode:'apply'}));
 assert.throws(()=>reviewRelease({...opts,target:signed({...next,version:'0.9.8'})}),/Versi sama/);
});
test('rollback requires verified older candidate compatible with original upgrade range, never authorizes execution',t=>{
 const {opts,base,signed}=fixture(t);
 const rollback={...opts,mode:'rollback',currentVersion:'0.9.9',current:opts.target,target:opts.current,currentArtifact:opts.targetArtifact,targetArtifact:opts.currentArtifact};
 const p=reviewRelease(rollback);assert.equal(p.relation,'downgrade');assert.equal(p.targetCommit,base.commit);assert.equal(p.canRollback,false);assert.equal(p.canDeploy,false);
 assert.throws(()=>reviewRelease({...rollback,mode:'check'}),/Downgrade/);
 assert.throws(()=>reviewRelease({...rollback,target:signed({...base,version:'0.9.6',minFrom:'0.9.5',maxFrom:'0.9.6'})}),/rentang/);
 assert.throws(()=>reviewRelease({...opts,mode:'rollback'}),/Rollback/);
});
test('release CLI only reads explicit files and returns review plan, not deployment',t=>{
 const {opts,dir}=fixture(t);
 const files={'wrangler.jsonc':JSON.stringify(config),'package.json':JSON.stringify({version:opts.currentVersion}),'key.pem':opts.publicPem,'current.json':JSON.stringify(opts.current),'target.json':JSON.stringify(opts.target)};
 for(const [name,content] of Object.entries(files))writeFileSync(join(dir,name),content);
 const before=readdirSync(dir).sort(),root=pathToFileURL(dir+'/'),output=[];
 const args=['--check','stable',join(dir,'key.pem'),join(dir,'current.json'),opts.currentArtifact,join(dir,'target.json'),opts.targetArtifact];
 const p=runReleaseReview(args,root,s=>output.push(s));
 assert.equal(JSON.parse(output[0]).targetCommit,p.targetCommit);assert.equal(p.reviewRequired,true);
 assert.throws(()=>runReleaseReview(['--apply',...args.slice(1)],root,()=>{}));
 assert.deepEqual(readdirSync(dir).sort(),before);
 for(const [name,content] of Object.entries(files))assert.equal(readFileSync(join(dir,name),'utf8'),content);
});
