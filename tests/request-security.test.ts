import {test} from 'node:test';
import assert from 'node:assert/strict';
import {boundedText,BodyLimitError,secureResponse} from '../src/request-security.ts';
test('stream body limit checks bytes and rejects oversized undeclared data',async()=>{
 const make=(text:string)=>new Request('https://test.invalid',{method:'POST',body:text});
 assert.equal(await boundedText(make('é'),2),'é');
 await assert.rejects(boundedText(make('éé'),3),BodyLimitError);
 await assert.rejects(boundedText(new Request('https://test.invalid',{method:'POST',headers:{'Content-Length':'999'},body:'a'}),10),BodyLimitError);
});
test('security headers preserve dashboard policy and authenticated response content',async()=>{
 const res=secureResponse(new Response('test',{status:401,headers:{'Content-Security-Policy':"script-src 'self'"}}));
 assert.equal(res.status,401);assert.equal(await res.text(),'test');assert.equal(res.headers.get('Cache-Control'),'no-store');assert.equal(res.headers.get('X-Frame-Options'),'DENY');assert.equal(res.headers.get('Content-Security-Policy'),"script-src 'self'");
});
