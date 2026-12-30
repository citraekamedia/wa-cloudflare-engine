// Bounded auto recovery. A cron may replace a lost watchdog alarm, never
// override deliberate disconnect, a retry delay, or a cooldown.
export type RecoveryInput={enabled:boolean;hasSocket:boolean;starting:boolean;retryAt?:number;oldAlarmAt?:number|null;attempts:number;cycles:number;now:number};
export function recoveryDecision(s:RecoveryInput):'disabled'|'healthy'|'waiting'|'resume'|'retry-limit'{
 if(!s.enabled)return 'disabled';
 if(s.hasSocket||s.starting)return 'healthy';
 if(s.retryAt!==undefined&&s.retryAt>s.now)return 'waiting';
 // Legacy deployments did not record retryAt, but stored their alarm.
 if(s.retryAt===undefined&&(s.attempts>0||s.cycles>0)&&s.oldAlarmAt!=null&&s.oldAlarmAt>s.now)return 'waiting';
 if(s.retryAt===undefined&&s.attempts>=6)return 'retry-limit';
 return 'resume';
}
