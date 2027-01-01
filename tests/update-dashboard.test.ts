import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {createHash,webcrypto} from 'node:crypto';
import {backupCryptoJs} from '../src/backup-crypto-dashboard.ts';
import {updateHtml,updateJs} from '../src/update-dashboard.ts';
import {dashboardHtml,dashboardJs} from '../src/dashboard.ts';
const plan={mode:'check',worker:'wa-client-test',channel:'stable',targetChannel:'stable',relation:'upgrade',currentVersion:'0.9.8',targetVersion:'0.9.9',currentCommit:'a'.repeat(40),targetCommit:'b'.repeat(40),currentArtifactSha256:'a'.repeat(64),targetArtifactSha256:'b'.repeat(64),keyFingerprint:'c'.repeat(64),configFingerprint:'d'.repeat(64),storageEpoch:1,signatureVerified:true,artifactsVerified:true,compatibilityDeclared:true,liveVersionVerified:false,canDeploy:false,canRollback:false,reviewRequired:true};
function backup(createdAt=Date.now(),rows:unknown[]=[['ec:synthetic',{name:'private synthetic'}]]){
 const payload={format:'wa-sales-business',version:2,createdAt,rows};
 return {...payload,checksum:createHash('sha256').update(JSON.stringify(payload)).digest('hex')};
}
function harness(){
 const nodes=new Map<string,any>();const get=(id:string)=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',disabled:false,checked:false,files:[],events:{},addEventListener(type:string,cb:Function){this.events[type]=cb}});return nodes.get(id)};
 const ctx={$:get,active:true,generation:1,crypto:webcrypto,TextEncoder,TextDecoder,btoa,atob,fetch(){throw Error('network forbidden')}};
 const ui=runInNewContext(backupCryptoJs+'\n'+updateJs+'\n;({inspectUpdatePlan,inspectUpdateBackup,updateObservedVersion,validateUpdateFiles,simulateUpdate,resetUpdateCenter,invalidateUpdateFiles,renderUpdateCenter,encryptBusinessBackup})',ctx);
 const file=(v:any)=>new Blob([JSON.stringify(v)],{type:'application/json'});
 async function select(p:any=plan,b:any=backup()){get('update-plan-file').files=[file(p)];ui.invalidateUpdateFiles();get('update-backup-file').files=[new Blob([await ui.encryptBusinessBackup(JSON.stringify(b),'synthetic-backup-passphrase')],{type:'application/json'})];get('update-backup-password').value='synthetic-backup-passphrase'}
 function approve(phrase='SIMULASI UPDATE'){get('update-attest').checked=true;get('update-confirm').value=phrase;ui.renderUpdateCenter()}
 return {ui,get,ctx,select,approve};
}
test('Update Center is integrated in dashboard with no deploy or restore command',()=>{
 assert.match(dashboardHtml,/id="nav-update"/);assert.ok(dashboardHtml.includes(updateHtml));
 assert.match(dashboardJs,/function renderStatus\(s\)\{updateObservedVersion\(s.backendVersion\)/);
 assert.match(dashboardJs,/function syncFailed\(e\)\{updateObservedVersion\(null\)/);
 assert.match(dashboardJs,/function logout\(\)\{resetUpdateCenter\(\)/);
 assert.doesNotMatch(updateJs,/\bfetch\b|localStorage|sessionStorage|\/api\/|innerHTML/);
});
test('review import rejects unsafe plans, wrong channel, wrong direction and master name',()=>{
 const {ui}=harness();assert.equal(ui.inspectUpdatePlan(plan).targetVersion,'0.9.9');
 for(const p of [{...plan,canDeploy:true},{...plan,canRollback:true},{...plan,signatureVerified:false},{...plan,targetChannel:'beta'},{...plan,worker:'wa-cloudflare-engine'},{...plan,targetVersion:'0.9.7'},{...plan,targetVersion:'0.9.8'},{...plan,targetCommit:'main'}])assert.throws(()=>ui.inspectUpdatePlan(p));
});
test('backup integrity is validated locally and rejects corruption, legacy, duplicate and forbidden rows, stale backup',async()=>{
 const {ui}=harness();const b=backup();const result=await ui.inspectUpdateBackup(b);assert.equal(result.count,1);assert.equal(Object.keys(result).sort().join(','),'count,createdAt');
 for(const v of [{...b,checksum:'a'.repeat(64)},{...b,version:1},backup(Date.now()-90000000),backup(Date.now(),[['ec:test',1],['ec:test',2]]),backup(Date.now(),[['auth:creds',{secret:'synthetic'}]]),backup(Date.now(),[['ec:fu-queue',[]]])])await assert.rejects(ui.inspectUpdateBackup(v));
});
test('update simulation requires observed matching version, explicit approval and consumes approval once',async()=>{
 const {ui,get,select,approve}=harness();await select();await ui.validateUpdateFiles();approve();assert.equal(ui.simulateUpdate(),false);
 ui.updateObservedVersion('0.9.8');assert.equal(ui.simulateUpdate(),false);approve();
 assert.equal(get('update-simulate').disabled,false);assert.equal(ui.simulateUpdate(),true);assert.equal(ui.simulateUpdate(),false);
 assert.match(get('update-history').textContent,/0\.9\.8 → 0\.9\.9/);assert.doesNotMatch(get('update-history').textContent,/private synthetic/);
 approve();ui.updateObservedVersion(null);assert.equal(ui.simulateUpdate(),false);
 ui.updateObservedVersion('0.9.7');approve();assert.equal(ui.simulateUpdate(),false);
 ui.resetUpdateCenter();assert.equal(get('update-history').textContent,'Belum ada simulasi.');assert.equal(get('update-plan-file').value,'');
});
test('rollback uses distinct confirmation and late validation after file changes or logout cannot authorize',async()=>{
 const {ui,ctx,get,select,approve}=harness();
 await select({...plan,mode:'rollback',relation:'downgrade',targetVersion:'0.9.7'});ui.updateObservedVersion('0.9.8');await ui.validateUpdateFiles();approve();assert.equal(ui.simulateUpdate(),false);
 approve('SIMULASI ROLLBACK');assert.equal(ui.simulateUpdate(),true);assert.match(get('update-history').textContent,/Rollback/);
 let resolve!: (value:string)=>void;await select();get('update-plan-file').files=[{size:100,text:()=>new Promise<string>(r=>{resolve=r})}];
 const pending=ui.validateUpdateFiles();assert.equal(get('update-validate').disabled,true);await ui.validateUpdateFiles();ui.invalidateUpdateFiles();resolve(JSON.stringify(plan));await pending;approve();assert.equal(ui.simulateUpdate(),false);
 let resolve2!: (value:string)=>void;get('update-plan-file').files=[{size:100,text:()=>new Promise<string>(r=>{resolve2=r})}];const pending2=ui.validateUpdateFiles();ctx.generation++;ctx.active=false;ui.resetUpdateCenter();resolve2(JSON.stringify(plan));await pending2;assert.equal(get('update-plan-status').textContent,'');assert.equal(get('update-history').textContent,'Belum ada simulasi.');
});
