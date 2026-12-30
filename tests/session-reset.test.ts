import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authGeneration,generationMatches,resetLocalSession,AUTH_GENERATION,RESET_PENDING,BLOCKED_CODE} from '../src/session-reset.ts';

class Storage{
 rows=new Map<string,unknown>();alarm:number|null=123;
 async get<T>(k:string){return structuredClone(this.rows.get(k)) as T|undefined}
 async put(k:string|Record<string,unknown>,v?:unknown){if(typeof k==='string')this.rows.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))this.rows.set(key,structuredClone(value))}
 async delete(k:string|string[]){if(Array.isArray(k)){assert.ok(k.length<=128);let n=0;for(const key of k)if(this.rows.delete(key))n++;return n}return this.rows.delete(k)}
 async list({prefix,limit}:{prefix:string;limit:number}){return new Map([...this.rows].filter(([k])=>k.startsWith(prefix)).sort(([a],[b])=>a.localeCompare(b)).slice(0,limit))}
 async deleteAlarm(){this.alarm=null}
 async transaction<T>(fn:(tx:Storage)=>Promise<T>){const old=structuredClone(this.rows);try{return await fn(this)}catch(e){this.rows=old;throw e}}
}
const db=(s:Storage)=>s as unknown as DurableObjectStorage;
test('reset removes only auth keys and derived LID cache; business state is retained',async()=>{
 const s=new Storage(),business={'ec:product:a':{name:'AI Chatbot'},'ec:image:a':'image','ec:bot':{aiEnabled:true},'ec:faq':['FAQ'],'ec:order:1':{total:1},'ec:customer:1':{id:'customer'},'msg:1':{text:'hello'},'outgoing:v1':['delivery'],diagnostics:['log'],'ec:ai-budget':{count:6}};
 await s.put({...business,'auth:creds':'old','auth:key:session:a':'session','auth:key:pre-key:b':'prekey','lid:1':'6281234567890',enabled:false,retryAt:123,attempts:3,[BLOCKED_CODE]:401});
 const old=await authGeneration(db(s));assert.equal(old,'legacy');assert.equal(await generationMatches(db(s),old),true);
 const result=await resetLocalSession(db(s));assert.equal(result.complete,true);assert.equal(result.removed,3);
 for(const k of ['auth:creds','auth:key:session:a','auth:key:pre-key:b','lid:1','retryAt',BLOCKED_CODE,RESET_PENDING])assert.equal(await s.get(k),undefined);
 for(const [k,v] of Object.entries(business))assert.deepEqual(await s.get(k),v);
 assert.equal(await s.get('enabled'),false);assert.equal(await s.get('attempts'),0);assert.equal(s.alarm,null);
 assert.equal(await generationMatches(db(s),old),false);
 assert.equal(await generationMatches(db(s),(await s.get<string>(AUTH_GENERATION))!),true);
});
test('bounded partial reset remains fenced and can safely resume without touching products',async()=>{
 const s=new Storage();await s.put({'ec:product:a':{name:'Product'},'auth:creds':'old',enabled:false});
 for(let i=0;i<260;i++)await s.put('auth:key:k'+i,'old');
 const first=await resetLocalSession(db(s),1);
 assert.equal(first.complete,false);assert.equal(first.removed,128);assert.equal(await s.get(RESET_PENDING),true);
 assert.equal(await generationMatches(db(s),await authGeneration(db(s))),false);
 assert.equal((await s.list({prefix:'auth:key:',limit:1000})).size,132);
 const second=await resetLocalSession(db(s),2);assert.equal(second.complete,true);assert.equal(await s.get(RESET_PENDING),undefined);
 assert.equal((await s.list({prefix:'auth:key:',limit:1000})).size,0);
 assert.deepEqual(await s.get('ec:product:a'),{name:'Product'});
});
