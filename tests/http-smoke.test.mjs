import {test} from 'node:test';
import assert from 'node:assert/strict';
import {smokeOrigin,readOnlySmoke} from '../scripts/http-smoke.mjs';
test('readiness smoke rejects unsafe origins and never follows redirects or sends mutating requests',async()=>{
 const token='synthetic-local-token-not-a-real-secret',calls=[],logs=[];
 for(const url of ['http://example.test','https://user:secret@example.test','https://example.test/path','https://example.test/?token=x','https://example.test/#fragment'])assert.throws(()=>smokeOrigin(url),/origin/);
 assert.equal(smokeOrigin('http://127.0.0.1:8787'),'http://127.0.0.1:8787');
 const fetcher=async(url,opts)=>{
  const path=new URL(url).pathname;calls.push([path,opts]);
  const headers={'cache-control':'no-store'};
  if(path==='/health')return Response.json({ok:true,version:'0.9.8'},{headers});
  if(path==='/__internal/watchdog')return Response.json({error:'Not found'},{status:404,headers});
  if(!opts.headers.Authorization)return Response.json({error:'Unauthorized'},{status:401,headers});
  return Response.json({status:'online',backendVersion:'0.9.8',admin:{phone:'private'}},{headers});
 };
 await readOnlySmoke({base:'https://example.test',token,expectedVersion:'0.9.8',fetcher,log:s=>logs.push(s)});
 assert.deepEqual(calls.map(c=>c[0]),['/health','/status','/__internal/watchdog','/status']);
 assert.ok(calls.every(c=>c[1].method==='GET'&&c[1].redirect==='error'&&!c[1].body));
 assert.equal(calls[0][1].headers.Authorization,undefined);assert.equal(calls[3][1].headers.Authorization,'Bearer '+token);
 assert.ok(logs.every(s=>!s.includes(token)&&!s.includes('private')));
 await assert.rejects(readOnlySmoke({base:'https://example.test',token,expectedVersion:'0.9.9',fetcher,log:()=>{}}),/health version/);
});
