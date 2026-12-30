// Reset local credentials immediately by rotating the active key namespace.
// Retired namespaces are inaccessible to the new auth store and cleaned in
// bounded batches. Never use deleteAll (business data shares the same DO).
export const AUTH_GENERATION='auth:generation',AUTH_NAMESPACE='auth:namespace',RESET_PENDING='session:resetPending',BLOCKED_CODE='session:blockedCode',RETIRED_KEYS='session:retiredKeys';
export const RESET_CONFIRMATION='RESET_SESSION';
type Store=DurableObjectStorage|DurableObjectTransaction;
type Cleanup={prefixes:string[];removed:number;nextAt:number};
const validNamespace=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
export async function authGeneration(storage:Store){return (await storage.get<string>(AUTH_GENERATION))??'legacy'}
export async function authNamespace(storage:Store){const v=await storage.get<string>(AUTH_NAMESPACE);return validNamespace(v)?v:undefined}
export function signalPrefix(namespace?:string){return namespace?'auth:v2:'+namespace+':key:':'auth:key:'}
export function lidPrefix(namespace?:string){return namespace?'session-lid:'+namespace+':':'lid:'}
export async function generationMatches(storage:Store,generation:string){return !(await storage.get<boolean>(RESET_PENDING))&&await authGeneration(storage)===generation}
const validPrefix=(prefix:string)=>prefix==='auth:key:'||prefix==='lid:'||/^auth:v2:[a-f0-9-]{36}:key:$/.test(prefix)||/^session-lid:[a-f0-9-]{36}:$/.test(prefix);
export async function cleanupStatus(storage:Store){const state=await storage.get<Cleanup>(RETIRED_KEYS);return {cleanupPending:!!state?.prefixes.length,cleanupRemoved:state?.removed??0}}
// A reset's confirmation authorizes retirement and deletion of only the old
// Signal namespace and LID lookup cache. Legacy 0.6.1 partial resets use the
// old prefixes; this also upgrades them without reading their remaining keys.
export async function resetLocalSession(storage:DurableObjectStorage){
 await storage.transaction(async tx=>{
  const namespace=await authNamespace(tx),current=await tx.get<Cleanup>(RETIRED_KEYS),next=crypto.randomUUID();
  const prefixes=[...new Set([...(current?.prefixes??[]),signalPrefix(namespace),lidPrefix(namespace)])];
  await tx.put({[AUTH_GENERATION]:next,[AUTH_NAMESPACE]:next,[RETIRED_KEYS]:{prefixes,removed:current?.removed??0,nextAt:0},enabled:false,attempts:0,recoveryCycles:0});
  await tx.delete('auth:creds');await tx.delete('retryAt');await tx.delete(BLOCKED_CODE);await tx.delete(RESET_PENDING);
 });
 return {complete:true,...await cleanupStatus(storage)};
}
// At most 128 actual key deletions per batch. Recovery cron is every two minutes but
// cleanup is throttled to one batch per five minutes, independent of alarm
// recovery. Each transaction compares prefixes with the current namespace.
export async function cleanupRetired(storage:DurableObjectStorage,{force=false,now=Date.now()}={}){
 return storage.transaction(async tx=>{
  const state=await tx.get<Cleanup>(RETIRED_KEYS);
  if(!state?.prefixes.length||(!force&&state.nextAt>now))return {cleanupPending:!!state?.prefixes.length,cleanupRemoved:state?.removed??0,worked:false};
  const namespace=await authNamespace(tx),active=new Set([signalPrefix(namespace),lidPrefix(namespace)]);
  // Ignore only invalid metadata or an active namespace; never delete it.
  const prefixes=state.prefixes.filter(prefix=>validPrefix(prefix)&&!active.has(prefix));
  if(prefixes.length){
   const prefix=prefixes[0],rows=await tx.list({prefix,limit:128});
   const count=rows.size?await tx.delete([...rows.keys()]):0;state.removed+=count;
   if(rows.size<128&&count===rows.size)prefixes.shift();
  }
  state.prefixes=prefixes;state.nextAt=now+5*60_000;await tx.put(RETIRED_KEYS,state);
  return {cleanupPending:!!prefixes.length,cleanupRemoved:state.removed,worked:true};
 });
}
