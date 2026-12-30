import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DiagnosticLimiter,KeyedSerial,runtimeSavings} from '../src/optimization.ts';
import {allowedDuringTakeover} from '../src/sales.ts';
import {persistChangedAuth} from '../src/auth-persistence.ts';
import {resetLocalSession} from '../src/session-reset.ts';
class Store{
 rows=new Map<string,unknown>();writes=0;deletes=0;
 async get(k:string|string[]){if(Array.isArray(k))return new Map(k.filter(x=>this.rows.has(x)).map(x=>[x,structuredClone(this.rows.get(x))]));return structuredClone(this.rows.get(k))}
 async put(k:string|Record<string,unknown>,v?:unknown){if(typeof k==='string'){this.rows.set(k,structuredClone(v));this.writes++}else for(const [key,val] of Object.entries(k)){this.rows.set(key,structuredClone(val));this.writes++}}
 async delete(k:string|string[]){const keys=Array.isArray(k)?k:[k];this.deletes+=keys.length;return keys.reduce((n,key)=>n+Number(this.rows.delete(key)),0)}
 async transaction<T>(fn:(tx:Store)=>Promise<T>){return fn(this)}
}
test('auth skips identical writes and absent deletes; changed keys persist and retired generations cannot write',async()=>{
 const s=new Store(),db=s as unknown as DurableObjectStorage;
 const save=(entries:[string,string|null][])=>persistChangedAuth(db,'legacy',()=>entries);
 assert.equal(await save([['auth:creds','creds1'],['auth:key:session:foo','key1']]),0);
 assert.equal(s.writes,2);
 assert.equal(await save([['auth:creds','creds1'],['auth:key:session:foo','key1']]),2);assert.equal(s.writes,2);
 assert.equal(await save([['auth:creds','creds2'],['auth:key:session:foo','key2']]),0);assert.equal(s.writes,4);
 assert.equal(await s.get('auth:key:session:foo'),'key2');
 assert.equal(await save([['auth:key:session:foo',null]]),0);assert.equal(s.deletes,1);
 assert.equal(await save([['auth:key:session:foo',null]]),1);assert.equal(s.deletes,1);
 await resetLocalSession(db);const writes=s.writes;assert.equal(await save([['auth:creds','old'],['auth:key:session:foo','old']]),0);assert.equal(s.writes,writes);
 assert.equal(await s.get('auth:creds'),undefined);
});
test('diagnostic throttling only affects repetitive successes and remains runtime-local',()=>{
 const limiter=new DiagnosticLimiter();assert.equal(limiter.allow('ai_reply_ready',undefined,1000),true);
 assert.equal(limiter.allow('ai_reply_ready',undefined,2000),false);
 assert.equal(limiter.allow('ai_reply_ready',undefined,61000),true);
 for(const event of ['connection_closed','handoff_notice_submitted','order_notice_unknown','auth_persist_failed']){
  assert.equal(limiter.allow(event,undefined,1000),true);assert.equal(limiter.allow(event,undefined,1001),true);
 }
 assert.equal(limiter.allow('ai_reply_ready',500,61001),true);
 const counters=runtimeSavings(123);assert.equal(counters.startedAt,123);assert.equal(counters.authWritesAvoided,0);
});
test('one customer conversation is serialized while another is independent; rejection cannot jam queue',async()=>{
 const q=new KeyedSerial(),order:string[]=[];
 let release!:()=>void;const wait=new Promise<void>(r=>{release=r});
 const first=q.run('a',async()=>{order.push('first');await wait;throw Error('test')});
 const second=q.run('a',async()=>{order.push('second');return 2});
 const other=q.run('b',async()=>{order.push('other');return 3});
 assert.equal(await other,3);assert.deepEqual(order,['first','other']);
 release();await assert.rejects(first,/test/);assert.equal(await second,2);assert.deepEqual(order,['first','other','second']);
 assert.equal(await q.run('a',async()=>4),4);
});
test('only explicit payment/status/resume/opt-out may respond during manual takeover',()=>{
 for(const s of ['SUDAH BAYAR INV-ABC','Konfirmasi pembayaran','STATUS ORDER','invoice','BOT','lupa chat'])assert.equal(allowedDuringTakeover(s),true);
 for(const s of ['Beli','katalog','apakah ada promo?','Halo','demo'])assert.equal(allowedDuringTakeover(s),false);
});
