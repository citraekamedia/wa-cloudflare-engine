// Application-side circuit breakers, not Cloudflare account billing metrics.
export const DAILY_CONNECTION_LIMIT=24;
export const utcReset=(now:number)=>Math.floor(now/86400000)*86400000+86400000;
export type ConnectionBudget={day:number;count:number};
export function connectionBudget(old:ConnectionBudget|undefined,now:number){
 const day=utcReset(now)-86400000,count=old?.day===day?old.count:0;
 return {allowed:count<DAILY_CONNECTION_LIMIT,next:{day,count:count<DAILY_CONNECTION_LIMIT?count+1:count},resetAt:day+86400000};
}
export function durationQuotaError(message:string){
 return /durable objects?.{0,120}(?:daily|free tier|duration).{0,120}(?:limit|quota)|(?:exceeded|exhausted).{0,120}durable objects?.{0,120}duration/i.test(message)&&/limit|quota/i.test(message)&&/exceeded|exhausted|blocked/i.test(message);
}
