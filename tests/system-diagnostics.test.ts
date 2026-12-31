import {test} from 'node:test';
import assert from 'node:assert/strict';
import {systemDiagnostics} from '../src/system-diagnostics.ts';
test('diagnostic guidance distinguishes disabled, login, online and stale watchdog',()=>{
 const base={status:'offline',enabled:false,loginRequired:false,resetPending:false,lastWatchdogAt:null};
 assert.equal(systemDiagnostics(base).connection.level,'info');
 assert.equal(systemDiagnostics({...base,loginRequired:true}).connection.level,'warning');
 assert.equal(systemDiagnostics({...base,enabled:true,status:'online',lastWatchdogAt:1000},2000).connection.level,'ok');
 assert.equal(systemDiagnostics({...base,lastWatchdogAt:1000},302000).watchdog.level,'warning');
 assert.equal(systemDiagnostics({...base,resetPending:true}).connection.level,'warning');
 assert.equal(systemDiagnostics({...base,cleanupPending:true}).cleanup.level,'warning');
});
