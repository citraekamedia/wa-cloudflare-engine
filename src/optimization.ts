// Runtime-only counters: never add a database write for metering.
export type RuntimeSavings={startedAt:number;incomingAccepted:number;incomingDuplicates:number;customerWritesAvoided:number;authWritesAvoided:number;diagnosticWritesAvoided:number;handoffRecoveryRuns:number;orderRecoveryAttempts:number};
export function runtimeSavings(now=Date.now()):RuntimeSavings{return {startedAt:now,incomingAccepted:0,incomingDuplicates:0,customerWritesAvoided:0,authWritesAvoided:0,diagnosticWritesAvoided:0,handoffRecoveryRuns:0,orderRecoveryAttempts:0}}
const repetitiveSuccess=new Set(['chatbot_reply_submitted','ai_reply_ready','catalog_request_received','product_knowledge_reply','ai_catalog_polished','catalog_polish_local']);
export class DiagnosticLimiter{
 private last=new Map<string,number>();
 allow(event:string,code:unknown,now=Date.now()){
  // Keep connection/notice/failure logs intact; throttle only repetitive success.
  if(code!==undefined||!repetitiveSuccess.has(event))return true;
  const previous=this.last.get(event);
  if(previous!==undefined&&now>=previous&&now-previous<60_000)return false;
  this.last.set(event,now);return true;
 }
}
// Serialize per customer, not globally; preserve independent conversations and
// release the map entry even after rejected work.
export class KeyedSerial{
 private chains=new Map<string,Promise<unknown>>();
 run<T>(key:string,work:()=>Promise<T>):Promise<T>{
  const previous=this.chains.get(key)??Promise.resolve();
  const result=previous.then(work,work);
  const tail=result.then(()=>undefined,()=>undefined);
  this.chains.set(key,tail);
  void tail.then(()=>{if(this.chains.get(key)===tail)this.chains.delete(key)});
  return result;
 }
}
