import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createClientSetup,runSetupWizard,runClientSetup} from '../scripts/client-setup.mjs';
import {validateDedicatedConfig} from '../scripts/client-preflight.mjs';
import {compareVersions,reviewUpdate,runUpdateCheck} from '../scripts/client-update.mjs';
const master=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
const brand={name:'Asisten Aceh',owner:'Toko & Mitra',mark:'AM'};
const target={version:'0.9.9',commit:'a'.repeat(40),channel:'draft'};
test('client setup adds only reviewed public branding and unique Worker name',()=>{
 const c=createClientSetup(master,'aceh',brand);
 assert.deepEqual(c.vars,{BRAND_NAME:brand.name,BRAND_OWNER:brand.owner,BRAND_MARK:brand.mark});
 const {vars,...rest}=c;assert.deepEqual({...rest,name:master.name},master);assert.equal(validateDedicatedConfig(c),true);
 for(const bad of [{...brand,name:'<script>bad</script>'},{...brand,owner:'https://secret.example'},{...brand,mark:'ABCD'},{...brand,token:'secret'}])assert.throws(()=>createClientSetup(master,'aceh',bad));
 assert.throws(()=>validateDedicatedConfig({...c,vars:{...c.vars,API_TOKEN:'synthetic'}}));
 assert.throws(()=>validateDedicatedConfig({...c,account_id:'foreign'}));
});
test('interactive setup requires explicit confirmation, creates exclusive draft, never replaces master',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'wa-setup-')),root=pathToFileURL(dir+'/'),original=JSON.stringify(master),file=join(dir,'wrangler.wa-client-aceh.jsonc');
 try{
  writeFileSync(join(dir,'wrangler.jsonc'),original);
  function askFor(answer){const inputs=['aceh',brand.name,brand.owner,brand.mark,answer];return async()=>inputs.shift()}
  assert.equal(await runSetupWizard(askFor('batal'),root,()=>{}),false);assert.throws(()=>readFileSync(file),{code:'ENOENT'});
  assert.equal(await runSetupWizard(askFor('SIMPAN'),root,()=>{}),true);
  const created=readFileSync(file,'utf8');assert.equal(JSON.parse(created).vars.BRAND_MARK,'AM');
  assert.throws(()=>runClientSetup({slug:'aceh',branding:brand,write:true},root,()=>{}),{code:'EEXIST'});
  assert.equal(readFileSync(file,'utf8'),created);assert.equal(readFileSync(join(dir,'wrangler.jsonc'),'utf8'),original);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('update manager compares numeric versions and never authorizes draft, claimed release, same or downgrade',()=>{
 const config=createClientSetup(master,'aceh',brand);
 assert.equal(compareVersions('0.9.9','0.9.10'),'upgrade');assert.equal(compareVersions('0.9.10','0.9.9'),'downgrade');assert.equal(compareVersions('0.9.8','0.9.8'),'same');
 assert.throws(()=>compareVersions('0.09.8','0.9.9'));
 for(const v of [target,{...target,channel:'release'},{...target,version:'0.9.8'},{...target,version:'0.9.7'}]){
  const p=reviewUpdate({config,currentVersion:'0.9.8',target:v});assert.equal(p.canDeploy,false);assert.equal(p.reviewRequired,true);assert.equal(p.worker,'wa-client-aceh');assert.match(p.configFingerprint,/^[a-f0-9]{64}$/);assert.equal(p.targetCommit,v.commit);
 }
 assert.throws(()=>reviewUpdate({config:master,currentVersion:'0.9.8',target}));
 assert.throws(()=>reviewUpdate({config,currentVersion:'0.9.8',target:{...target,commit:'main'}}));
 assert.throws(()=>reviewUpdate({config,currentVersion:'0.9.8',target:{...target,command:'deploy'}}));
});
test('local update check uses client config and package version without modifying files',()=>{
 const dir=mkdtempSync(join(tmpdir(),'wa-update-')),root=pathToFileURL(dir+'/');
 try{
  const config=JSON.stringify(createClientSetup(master,'aceh',brand)),pkg=JSON.stringify({version:'0.9.8'});
  writeFileSync(join(dir,'wrangler.jsonc'),config);writeFileSync(join(dir,'package.json'),pkg);
  const output=[];const p=runUpdateCheck(target,root,s=>output.push(s));assert.equal(p.currentVersion,'0.9.8');assert.equal(JSON.parse(output[0]).canDeploy,false);
  assert.equal(readFileSync(join(dir,'wrangler.jsonc'),'utf8'),config);assert.equal(readFileSync(join(dir,'package.json'),'utf8'),pkg);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
