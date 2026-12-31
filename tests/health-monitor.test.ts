import {test} from 'node:test';
import assert from 'node:assert/strict';
import {observeHealth,healthSummary} from '../src/health-monitor.ts';
test('health samples survive serialization, ignore duplicate slots and preserve gaps',()=>{
 const t=120000;
 let h=observeHealth(undefined,t,'online');
 assert.equal(observeHealth(h,t+100,'offline'),h);
 h=observeHealth(JSON.parse(JSON.stringify(h)),4*t,'offline');
 h=observeHealth(h,5*t,'disabled');
 const v=healthSummary(h,5*t)['1'];
 assert.equal(v.online,1);assert.equal(v.offline,1);assert.equal(v.disabled,1);
 assert.equal(v.unknown,717);assert.equal(v.onlinePercent,50);
 assert.equal(healthSummary(h,1000*t)['1'].onlinePercent,null);
});
test('health data stays bounded and stale data is not counted',()=>{
 const t=120000;
 const h=observeHealth(observeHealth(undefined,t,'online'),40000*t,'offline');
 assert.equal(h.samples.length,21600);
 assert.equal(healthSummary(h,40000*t)['30'].online,0);
 assert.equal(healthSummary(h,40000*t)['30'].offline,1);
});

test('resource estimate distinguishes full-day scenario from missing observations',async()=>{
 const {resourceEstimate,observeHealth}=await import('../src/health-monitor.ts');const now=Date.now();
 const empty=resourceEstimate(undefined,now);assert.equal(empty.actualUsage,null);assert.equal(empty.observed,0);assert.equal(empty.continuousGBSeconds,11059.2);
 const one=resourceEstimate(observeHealth(undefined,now,'online'),now);assert.equal(one.observed,1);assert.equal(one.onlineSampleGBSeconds,15.36);assert.ok(one.continuousPercent>85&&one.continuousPercent<86);
});
