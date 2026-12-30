import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dashboardResponse,dashboardJs,dashboardHtml} from '../src/dashboard.ts';
import {qrSvg} from '../src/qr.ts';
test('dashboard routes served with CSP and no cache',async()=>{
 for(const path of ['/','/dashboard.css','/dashboard.js']){
  const response=dashboardResponse(path);assert.ok(response);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.match(response.headers.get('content-security-policy')??'',/frame-ancestors 'none'/);
 }
 assert.equal(dashboardResponse('/status'),undefined);assert.match(dashboardHtml,/type="password"/);
});
test('dashboard script parses and does not use persistent token storage or unsafe DOM sinks',()=>{
 assert.doesNotThrow(()=>new Function(dashboardJs));
 assert.doesNotMatch(dashboardJs,/(localStorage|sessionStorage|innerHTML|https?:\/\/)/);
 assert.match(dashboardJs,/Authorization:'Bearer '\+token/);
});
test('QR SVG contains only generated geometry with quiet zone, never raw payload',()=>{
 const svg=qrSvg('private-test-qr-payload');
 assert.match(svg,/viewBox="0 0 \d+ \d+"/);assert.match(svg,/<path d="M/);
 assert.doesNotMatch(svg,/private-test-qr-payload/);
 assert.doesNotMatch(svg,/<script|<image|href=/);
});
