import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateMasterConfig,dedicatedConfig,parseOptions,runPreflight,reviewedMasterConfig,validateProjectConfig} from '../scripts/client-preflight.mjs';

const master=reviewedMasterConfig();
test('reviewed Free-oriented master shape contains a single SQLite DO and no account or paid resource binding',()=>{
 assert.equal(validateMasterConfig(master),true);
 const actual=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
 assert.ok(['master','dedicated'].includes(validateProjectConfig(actual)));
 assert.equal(validateProjectConfig(dedicatedConfig(master,'client-test')),'dedicated');
 assert.throws(()=>validateProjectConfig({...dedicatedConfig(master,'client-test'),account_id:'bad'}));
 for(const change of [
  {observability:{...master.observability,logs:{...master.observability.logs,head_sampling_rate:1}}}, {account_id:'unexpected'}, {vars:{API_TOKEN:'synthetic'}}, {r2_buckets:[{binding:'R2'}]},
  {env:{production:{name:'other'}}}, {durable_objects:{...master.durable_objects,bindings:[...master.durable_objects.bindings,{name:'OTHER',class_name:'Other'}]}},
  {migrations:[{tag:'v1',new_classes:['WhatsAppSession']}]}, {triggers:{crons:['* * * * *']}}
 ])assert.throws(()=>validateMasterConfig({...master,...change}),/baseline/);
});
test('dedicated config changes only worker name and rejects unsafe slugs and deploy arguments',()=>{
 const a=dedicatedConfig(master,'aceh-one'),b=dedicatedConfig(master,'aceh-two');
 assert.equal(a.name,'wa-client-aceh-one');assert.notEqual(a.name,b.name);
 assert.deepEqual({...a,name:master.name},master);assert.equal(master.name,'wa-cloudflare-engine');
 a.durable_objects.bindings[0].name='changed';assert.equal(master.durable_objects.bindings[0].name,'SESSION');
 for(const slug of ['','../x','UPPER','-bad','bad-','a'.repeat(31),'a/b'])assert.throws(()=>dedicatedConfig(master,slug),/Slug/);
 assert.throws(()=>parseOptions(['--deploy']),/Tidak ada opsi deploy/);
});
test('preflight preview creates no config; explicit write cannot overwrite any existing client config or master',()=>{
 const dir=mkdtempSync(join(tmpdir(),'wa-client-preflight-')),root=pathToFileURL(dir+'/'),messages=[];
 try{
  const original=JSON.stringify(master);writeFileSync(join(dir,'wrangler.jsonc'),original);
  runPreflight(['--client','sample'],root,m=>messages.push(m));
  const output=join(dir,'wrangler.wa-client-sample.jsonc');assert.throws(()=>readFileSync(output),{code:'ENOENT'});
  assert.equal(JSON.parse(messages[0]).name,'wa-client-sample');
  runPreflight(['--client','sample','--write'],root,()=>{});
  const created=readFileSync(output,'utf8');assert.equal(JSON.parse(created).name,'wa-client-sample');
  assert.throws(()=>runPreflight(['--client','sample','--write'],root,()=>{}),{code:'EEXIST'});
  assert.equal(readFileSync(output,'utf8'),created);assert.equal(readFileSync(join(dir,'wrangler.jsonc'),'utf8'),original);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
