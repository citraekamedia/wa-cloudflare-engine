import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
test('pinned Workers media patch selects fetch and enforces a bounded byte body',async()=>{
 // Importing the entire patched Baileys package in Node would load its
 // Workers-only WASM module. Test the actual bounded upload helper in isolation.
 const source=await readFile(new URL('../node_modules/@whiskeysockets/baileys/lib/Utils/messages-media.js',import.meta.url),'utf8');
 assert.match(source,/WA_CF_MEDIA.*hasNodeHttpClient = \(\) => false/);
 const start=source.indexOf('const uploadWithFetch = '),end=source.indexOf('\n/**',start);
 assert.ok(start>=0&&end>start);
 let called=0,size=4;
 const fetch=async(url,opts)=>{called++;assert.equal(url,'https://example.invalid/test');assert.deepEqual([...opts.body],[1,2,3,4]);return Response.json({direct_path:'/uploaded'})};
 const fs={stat:async()=>({size}),readFile:async()=>Buffer.from([1,2,3,4])};
 const upload=runInNewContext(source.slice(start,end)+';uploadWithFetch',{fs,fetch,AbortSignal});
 const result=await upload({url:'https://example.invalid/test',filePath:'fake',headers:{},timeoutMs:1000});
 assert.equal(result.direct_path,'/uploaded');
 size=1024*1024+1;await assert.rejects(upload({url:'https://example.invalid/test',filePath:'fake',headers:{}}),/size limit/);assert.equal(called,1);
});
