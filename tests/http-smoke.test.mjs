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

test('public and auth smoke are Worker-only and never send token except authenticated auth check',async()=>{
 const token='synthetic-local-token-not-a-real-secret',calls=[],logs=[];
 const fetcher=async(url,opts)=>{
  const path=new URL(url).pathname;calls.push([path,opts]);
  assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');assert.equal(opts.body,undefined);
  const headers={'cache-control':'no-store'};
  if(path==='/health')return Response.json({ok:true,version:'0.9.8'},{headers});
  if(path==='/__internal/watchdog')return Response.json({error:'Not found'},{status:404,headers});
  if(path==='/api/v1/auth/check')return opts.headers.Authorization==='Bearer '+token?Response.json({authenticated:true,private:'never-log'},{headers}):Response.json({error:'Unauthorized'},{status:401,headers});
  throw Error('Unexpected SESSION route');
 };
 await readOnlySmoke({base:'https://example.test',mode:'public',expectedVersion:'0.9.8',fetcher,log:s=>logs.push(s)});
 assert.deepEqual(calls.map(c=>c[0]),['/health','/__internal/watchdog']);
 assert.ok(calls.every(c=>!c[1].headers.Authorization));
 assert.ok(logs.includes('Worker version 0.9.8'));
 calls.length=0;
 await readOnlySmoke({base:'https://example.test',mode:'auth',token,expectedVersion:'0.9.8',fetcher,log:s=>logs.push(s)});
 assert.deepEqual(calls.map(c=>c[0]),['/health','/__internal/watchdog','/api/v1/auth/check','/api/v1/auth/check']);
 assert.deepEqual(calls.map(c=>c[1].headers.Authorization),[undefined,undefined,undefined,'Bearer '+token]);
 assert.ok(logs.every(s=>!s.includes(token)&&!s.includes('never-log')));
 calls.length=0;
 await assert.rejects(readOnlySmoke({base:'https://example.test',mode:'auth',fetcher}),/TOKEN/);
 await assert.rejects(readOnlySmoke({base:'https://example.test',mode:'bad',token,fetcher}),/MODE/);
 assert.equal(calls.length,0);
});
test('auth-only smoke fails closed on absent or invalid auth endpoint',async()=>{
 const token='synthetic-local-token-not-a-real-secret';
 const fetcherFor=(status,body)=>async(url,opts)=>{
  const headers={'cache-control':'no-store'},path=new URL(url).pathname;
  if(path==='/health')return Response.json({ok:true,version:'0.9.8'},{headers});
  if(path==='/__internal/watchdog')return Response.json({}, {status:404,headers});
  if(path==='/api/v1/auth/check'&&!opts.headers.Authorization)return Response.json({}, {status:401,headers});
  if(path==='/api/v1/auth/check')return Response.json(body,{status,headers});
  throw Error('Unexpected SESSION route');
 };
 for(const [status,body] of [[404,{}],[503,{}],[200,{authenticated:false}]])await assert.rejects(readOnlySmoke({base:'https://example.test',token,mode:'auth',fetcher:fetcherFor(status,body),log:()=>{}}));
});

test('auth-only never forwards a token to an older or unknown backend',async()=>{
 const token='synthetic-local-token-not-a-real-secret';
 for(const version of ['0.9.7','0.9.10']){
  const calls=[];
  await assert.rejects(readOnlySmoke({base:'https://example.test',mode:'auth',token,log:()=>{},fetcher:async(url,opts)=>{
   calls.push([new URL(url).pathname,opts.headers.Authorization]);
   return Response.json({ok:true,version},{headers:{'cache-control':'no-store'}});
  }}),/auth-only requires reviewed backend/);
  assert.deepEqual(calls,[['/health',undefined]]);
 }
});

test('auth-only supports candidate 0.9.9 with exact expected version without touching SESSION',async()=>{
 const calls=[],token='synthetic-local-token-not-a-real-secret';
 await readOnlySmoke({base:'https://example.test',mode:'auth',token,expectedVersion:'0.9.9',log:()=>{},fetcher:async(url,opts)=>{
  const path=new URL(url).pathname;calls.push(path);const headers={'cache-control':'no-store'};
  if(path==='/health')return Response.json({ok:true,version:'0.9.9'},{headers});
  if(path==='/__internal/watchdog')return Response.json({},{status:404,headers});
  if(path==='/api/v1/auth/check')return opts.headers.Authorization?Response.json({authenticated:true},{headers}):Response.json({},{status:401,headers});
  throw Error('Unexpected SESSION route');
 } });assert.deepEqual(calls,['/health','/__internal/watchdog','/api/v1/auth/check','/api/v1/auth/check']);
});
