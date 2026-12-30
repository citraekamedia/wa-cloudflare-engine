export const FREE_BUDGET=13000;
export const estimatedDuration=(hours:number,sessions=1)=>hours*3600*0.128*sessions;
export const retryDelay=(attempt:number)=>Math.min(300_000,5000*2**Math.min(attempt,6));
export const shouldRetry=(code:number|undefined)=>![401,403,411,440,500].includes(code??0);
export const validPhone=(s:unknown):s is string=>typeof s==='string'&&/^[1-9][0-9]{7,14}$/.test(s);
export const validText=(s:unknown):s is string=>typeof s==='string'&&s.trim().length>0&&s.length<=2000;
export const keyName=(type:string,id:string)=>'auth:key:'+encodeURIComponent(type)+':'+encodeURIComponent(id);
