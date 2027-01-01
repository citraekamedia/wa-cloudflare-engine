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

// A read-only status observation must never report Online for a vanished
// transport. The watchdog remains the sole recovery mechanism.
type SessionStatus='recovering'|'offline'|'connecting'|'qr'|'online'|'retrying'|'blocked'|'error';
export function reportedSessionStatus(s:{status:SessionStatus;enabled:boolean;hasSocket:boolean;transportOpen:boolean;resetPending:boolean;loginRequired:boolean;retryAt?:number;now:number}):SessionStatus{
 if(s.resetPending)return 'offline';if(s.loginRequired)return 'blocked';
 if((s.status==='online'&&!s.transportOpen)||(s.status==='offline'&&!s.hasSocket&&s.enabled))return !s.enabled?'offline':s.retryAt!==undefined&&s.retryAt>s.now?'retrying':'recovering';
 return s.status;
}
