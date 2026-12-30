import { BufferJSON, initAuthCreds, proto, type AuthenticationState, type SignalKeyStore } from '@whiskeysockets/baileys';
import { keyName } from './policy.ts';
export async function authStore(storage:DurableObjectStorage){
 const encode=(value:unknown)=>JSON.stringify(value,BufferJSON.replacer);
 const decode=(value:string)=>JSON.parse(value,BufferJSON.reviver);
 const raw=await storage.get<string>('auth:creds');
 const creds=raw?decode(raw):initAuthCreds();
 if(!raw)await storage.put('auth:creds',encode(creds));
 const keys:SignalKeyStore={
   async get(type,ids){
     const result=Object.create(null);
     const records=await storage.get<string>(ids.map(id=>keyName(type,id)));
     for(const id of ids){
       const raw=records.get(keyName(type,id));if(raw===undefined)continue;
       let value=decode(raw);
       if(type==='app-state-sync-key')value=proto.Message.AppStateSyncKeyData.fromObject(value);
       result[id]=value;
     }
     return result;
   },
   async set(data){
     await storage.transaction(async txn=>{
       for(const [type,records] of Object.entries(data))for(const [id,value] of Object.entries(records??{})){
         const key=keyName(type,id);
         if(value===null||value===undefined)await txn.delete(key);
         else await txn.put(key,encode(value));
       }
     });
   },
   async *listIds(type){
     const prefix=keyName(type,'');
     const keys=await storage.list({prefix});
     for(const key of keys.keys())yield decodeURIComponent(key.slice(prefix.length));
   }
 };
 const state:AuthenticationState={creds,keys};
 return {state,save:async()=>storage.put('auth:creds',encode(state.creds))};
}
