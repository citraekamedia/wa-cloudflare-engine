import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authGeneration,authNamespace,signalPrefix,lidPrefix,generationMatches,resetLocalSession,cleanupRetired,cleanupStatus,AUTH_GENERATION,RESET_PENDING,BLOCKED_CODE,RETIRED_KEYS} from '../src/session-reset.ts';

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
test('reset isolates old auth, immediately deletes credentials, and cleanup preserves business records',async()=>{
 const s=new Storage(),business={'ec:product:a':{name:'AI Chatbot'},'ec:image:a':'image','ec:bot':{aiEnabled:true},'ec:faq':['FAQ'],'ec:order:1':{total:1},'ec:customer:1':{id:'customer'},'msg:1':{text:'hello'},'outgoing:v1':['delivery'],diagnostics:['log'],'ec:ai-budget':{count:6}};
 await s.put({...business,'auth:creds':'old','auth:key:session:a':'session','auth:key:pre-key:b':'prekey','lid:1':'6281234567890',enabled:false,retryAt:123,attempts:3,[BLOCKED_CODE]:401,[RESET_PENDING]:true});
 const old=await authGeneration(db(s));assert.equal(old,'legacy');
 const result=await resetLocalSession(db(s));assert.equal(result.complete,true);assert.equal(result.cleanupPending,true);
 for(const k of ['auth:creds','retryAt',BLOCKED_CODE,RESET_PENDING])assert.equal(await s.get(k),undefined);
 assert.equal(await generationMatches(db(s),old),false);
 const gen=(await s.get<string>(AUTH_GENERATION))!,ns=await authNamespace(db(s));
 assert.equal(await generationMatches(db(s),gen),true);assert.ok(ns);
 // New login can create keys immediately; cleanup must never touch them.
 await s.put({[signalPrefix(ns)+'session:a']:'new',[lidPrefix(ns)+'1']:'new','auth:creds':'new'});
 assert.equal((await cleanupRetired(db(s),{force:true,now:100})).cleanupRemoved,2);
 assert.equal((await cleanupRetired(db(s),{now:101})).worked,false);
 const last=await cleanupRetired(db(s),{now:300100});assert.equal(last.cleanupPending,false);assert.equal(last.cleanupRemoved,3);
 for(const k of ['auth:key:session:a','auth:key:pre-key:b','lid:1'])assert.equal(await s.get(k),undefined);
 assert.equal(await s.get(signalPrefix(ns)+'session:a'),'new');assert.equal(await s.get(lidPrefix(ns)+'1'),'new');assert.equal(await s.get('auth:creds'),'new');
 for(const [k,v] of Object.entries(business))assert.deepEqual(await s.get(k),v);
 assert.equal(await s.get('enabled'),false);assert.equal(await s.get('attempts'),0);
});
test('legacy pending reset with thousands of keys immediately opens fresh namespace; cleanup is capped',async()=>{
 const s=new Storage();await s.put({'ec:product:a':{name:'Product'},'auth:creds':'old',enabled:false,[RESET_PENDING]:true});
 for(let i=0;i<6000;i++)await s.put('auth:key:k'+i,'old');
 const result=await resetLocalSession(db(s));assert.equal(result.complete,true);assert.equal(await s.get(RESET_PENDING),undefined);
 const active=await authNamespace(db(s));assert.ok(active);
 assert.equal(await generationMatches(db(s),await authGeneration(db(s))),true);
 assert.equal((await s.list({prefix:'auth:key:',limit:10000})).size,6000);
 const first=await cleanupRetired(db(s),{now:100});assert.equal(first.cleanupRemoved,128);assert.equal(first.cleanupPending,true);
 assert.equal((await cleanupRetired(db(s),{now:101})).worked,false);
 assert.equal((await s.list({prefix:'auth:key:',limit:10000})).size,5872);
 assert.deepEqual(await s.get('ec:product:a'),{name:'Product'});
 // A second reset queues the prior namespace but preserves the new active keys.
 await s.put(signalPrefix(active)+'key','previous');
 await resetLocalSession(db(s));const next=await authNamespace(db(s));assert.notEqual(next,active);
 await s.put(signalPrefix(next)+'key','current');
 assert.equal((await cleanupStatus(db(s))).cleanupPending,true);
 const queue=await s.get<{prefixes:string[]}>(RETIRED_KEYS);assert.ok(queue?.prefixes.includes(signalPrefix(active)));assert.ok(!queue?.prefixes.includes(signalPrefix(next)));
});
