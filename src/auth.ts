import { BufferJSON, initAuthCreds, proto, type AuthenticationState, type SignalKeyStore } from '@whiskeysockets/baileys';
import {authGeneration,authNamespace,signalPrefix,generationMatches,RESET_PENDING} from './session-reset.ts';
import { keyName } from './policy.ts';
import {persistChangedAuth} from './auth-persistence.ts';
export async function authStore(storage:DurableObjectStorage,onAvoidedWrite:(count:number)=>void=()=>{}){
 const encode=(value:unknown)=>JSON.stringify(value,BufferJSON.replacer);
 const decode=(value:string)=>JSON.parse(value,BufferJSON.reviver);
 const {creds,generation,namespace}=await storage.transaction(async tx=>{
  if(await tx.get<boolean>(RESET_PENDING))throw Error('Session reset pending');
  const generation=await authGeneration(tx),namespace=await authNamespace(tx),raw=await tx.get<string>('auth:creds');
  const creds=raw?decode(raw):initAuthCreds();
  if(!raw)await tx.put('auth:creds',encode(creds));
  return {creds,generation,namespace};
 });
 const name=(type:string,id:string)=>signalPrefix(namespace)+keyName(type,id).slice('auth:key:'.length);
 const keys:SignalKeyStore={
   async get(type,ids){
     const result=Object.create(null);
     const records=await storage.transaction(async tx=>{
      if(!await generationMatches(tx,generation))return new Map<string,string>();
      return tx.get<string>(ids.map(id=>name(type,id)));
     });
     for(const id of ids){
       const raw=records.get(name(type,id));if(raw===undefined)continue;
       let value=decode(raw);
       if(type==='app-state-sync-key')value=proto.Message.AppStateSyncKeyData.fromObject(value);
       result[id]=value;
     }
     return result;
   },
   async set(data){
     const avoided=await persistChangedAuth(storage,generation,function*(){
       for(const [type,records] of Object.entries(data))for(const [id,value] of Object.entries(records??{})){
        yield [name(type,id),value===null||value===undefined?null:encode(value)];
       }
     });
     onAvoidedWrite(avoided);
   },
   async *listIds(type){
     const prefix=name(type,'');
     const keys=await storage.transaction(async tx=>await generationMatches(tx,generation)?tx.list({prefix}):new Map());
     for(const key of keys.keys())yield decodeURIComponent(key.slice(prefix.length));
   }
 };
 const state:AuthenticationState={creds,keys};
 return {state,save:async()=>{
  const skipped=await persistChangedAuth(storage,generation,()=>[['auth:creds',encode(state.creds)]]);onAvoidedWrite(skipped);
 }};
}
