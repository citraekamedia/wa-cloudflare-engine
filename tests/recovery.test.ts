import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recoveryDecision,reportedSessionStatus} from '../src/recovery.ts';
const base={enabled:true,hasSocket:false,starting:false,attempts:0,cycles:0,now:1000};
test('enabled session without socket resumes after unexpected restart, regardless of obsolete watchdog alarm',()=>{
 assert.equal(recoveryDecision({...base,oldAlarmAt:300000}),'resume');
});
test('watchdog never starts stopped or active session, nor duplicate handshake',()=>{
 assert.equal(recoveryDecision({...base,enabled:false}),'disabled');
 assert.equal(recoveryDecision({...base,hasSocket:true}),'healthy');
 assert.equal(recoveryDecision({...base,starting:true}),'healthy');
});
test('watchdog respects persisted retry/cooldown and legacy cooldown alarm',()=>{
 assert.equal(recoveryDecision({...base,retryAt:2000}),'waiting');
 assert.equal(recoveryDecision({...base,retryAt:999}),'resume');
 assert.equal(recoveryDecision({...base,cycles:1,oldAlarmAt:2000}),'waiting');
});
test('missing socket cannot loop beyond bounded consecutive recovery budget',()=>{
 assert.equal(recoveryDecision({...base,attempts:6}),'retry-limit');
 assert.equal(recoveryDecision({...base,attempts:6,retryAt:999}),'resume'); // final scheduled retry is allowed
});

test('read-only status cannot claim Online for a lost transport; retry, reset and blocked guards take precedence',()=>{
 const s={status:'online' as const,enabled:true,hasSocket:true,transportOpen:true,resetPending:false,loginRequired:false,now:1000};
 assert.equal(reportedSessionStatus(s),'online');assert.equal(reportedSessionStatus({...s,transportOpen:false}),'recovering');
 assert.equal(reportedSessionStatus({...s,transportOpen:false,retryAt:2000}),'retrying');assert.equal(reportedSessionStatus({...s,transportOpen:false,enabled:false}),'offline');
 assert.equal(reportedSessionStatus({...s,loginRequired:true}),'blocked');assert.equal(reportedSessionStatus({...s,resetPending:true}),'offline');
});
