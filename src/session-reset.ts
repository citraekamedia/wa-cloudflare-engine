// Reset only local WhatsApp credentials and the derived LID lookup cache.
// A durable generation fence prevents a stale socket from writing its keys
// after a reset. The incomplete marker prevents recovery after interruption.
export const AUTH_GENERATION='auth:generation',RESET_PENDING='session:resetPending',BLOCKED_CODE='session:blockedCode';
export const RESET_CONFIRMATION='RESET_SESSION';
export async function authGeneration(storage:DurableObjectStorage|DurableObjectTransaction){
 return (await storage.get<string>(AUTH_GENERATION))??'legacy';
}
export async function generationMatches(storage:DurableObjectStorage|DurableObjectTransaction,generation:string){
 return !(await storage.get<boolean>(RESET_PENDING))&&await authGeneration(storage)===generation;
}
// SQLite DO operations use bounded batches; a large/incomplete cleanup can
// safely be continued on a subsequent explicitly confirmed reset request.
export async function resetLocalSession(storage:DurableObjectStorage,maxBatches=20){
 await storage.transaction(async tx=>{
  await tx.put({[AUTH_GENERATION]:crypto.randomUUID(),[RESET_PENDING]:true,enabled:false,attempts:0,recoveryCycles:0});
  await tx.delete('auth:creds');await tx.delete('retryAt');await tx.delete(BLOCKED_CODE);
 });
 await storage.deleteAlarm();
 let removed=0;
 for(const prefix of ['auth:key:','lid:']){
  let complete=false;
  for(let i=0;i<=maxBatches;i++){
   const done=await storage.transaction(async tx=>{
    const keys=await tx.list({prefix,limit:128});
    if(keys.size===0)return {done:true,count:0};
    if(i===maxBatches)return {done:false,count:0};
    await tx.delete([...keys.keys()]);return {done:false,count:keys.size};
   });
   removed+=done.count;if(done.done){complete=true;break}
  }
  if(!complete)return {complete:false,removed};
 }
 await storage.delete(RESET_PENDING);
 return {complete:true,removed};
}
