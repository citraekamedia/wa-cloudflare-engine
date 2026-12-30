import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url),'utf8'));
test('release version matches root lock only; dependency metadata and pins are consistent',()=>{
 const pkg=read('../package.json'),lock=read('../package-lock.json');
 assert.equal(lock.version,pkg.version);assert.equal(lock.packages[''].version,pkg.version);
 for(const field of ['dependencies','devDependencies'])assert.deepEqual(lock.packages[''][field],pkg[field]);
 for(const [path,entry] of Object.entries(lock.packages)){
  if(!path||!entry.resolved?.startsWith('https://registry.npmjs.org/'))continue;
  assert.ok(entry.resolved.endsWith('-'+entry.version+'.tgz'),path+' version must match its tarball URL');
 }
 assert.equal(lock.packages['node_modules/@cspotcode/source-map-support'].dependencies['@jridgewell/trace-mapping'],'0.3.9');
 assert.equal(lock.packages['node_modules/@jridgewell/trace-mapping'].version,'0.3.9');
 assert.equal(lock.packages['node_modules/real-require'].version,'0.2.0');
 assert.equal(lock.packages['node_modules/youch-core'].version,'0.3.3');
});
