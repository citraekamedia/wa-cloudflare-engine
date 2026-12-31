import {FREE_BUDGET,estimatedDuration} from './policy.ts';
// Two-minute watchdog observations, not continuous uptime. Missing slots remain unknown.
// A compact bounded record survives instance eviction and deployment.
export const HEALTH_KEY='wa-health:v1';
const SLOT=120_000,DAY=720;
export type HealthState='online'|'offline'|'disabled';
export type HealthHistory={first:number;last:number;samples:string};
export function observeHealth(old:HealthHistory|undefined,now:number,state:HealthState):HealthHistory{
 const slot=Math.floor(now/SLOT),code=state==='online'?'1':state==='disabled'?'d':'0';
 if(!old)return {first:slot,last:slot,samples:code};
 if(slot<=old.last)return old;
 const gap=Math.min(slot-old.last-1,30*DAY-1);
 const samples=(old.samples+'?'.repeat(gap)+code).slice(-30*DAY);
 return {first:slot-samples.length+1,last:slot,samples};
}
export function healthSummary(old:HealthHistory|undefined,now:number){
 const slot=Math.floor(now/SLOT);
 return Object.fromEntries([1,7,30].map(days=>{
  const expected=days*DAY,from=slot-expected+1;
  const start=Math.max(0,from-(old?.first??slot)),end=Math.max(0,slot-(old?.first??slot)+1);
  const samples=old?.samples.slice(start,end)??'';
  const online=[...samples].filter(x=>x==='1').length,offline=[...samples].filter(x=>x==='0').length,disabled=[...samples].filter(x=>x==='d').length;
  const observed=online+offline+disabled;
  return [String(days),{online,offline,disabled,unknown:Math.max(0,expected-observed),observed,expected,onlinePercent:online+offline?100*online/(online+offline):null}];
 }));
}

// Scenario, not billed usage: a single always-active 128 MB object and a
// rolling 24-hour online sample proxy. Missing/offline slots may still bill.
export function resourceEstimate(history:HealthHistory|undefined,now:number,summary=healthSummary(history,now)){
 const day=summary['1'];
 const continuous=estimatedDuration(24),onlineSample=estimatedDuration(day.online/30);
 return {dailyDurationBudget:FREE_BUDGET,continuousGBSeconds:continuous,continuousPercent:100*continuous/FREE_BUDGET,onlineSampleGBSeconds:onlineSample,observed:day.observed,expected:day.expected,actualUsage:null,window:'rolling_24h',model:'single_object_128mb'};
}
