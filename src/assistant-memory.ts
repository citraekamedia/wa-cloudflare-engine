// Opt-in, per-customer, short-lived AI context. No full transcript or bot replies.
import {key,type DB} from './commerce.ts';
import {isSafeAiText} from './gemini.ts';
type Memory={expiresAt:number;turns:string[]};
const ttl=30*60_000;
const memoryKey=(id:string)=>key('ai-memory',id);
export async function enableMemory(db:DB,id:string,now=Date.now()){
 await db.put(memoryKey(id),{expiresAt:now+ttl,turns:[]} satisfies Memory);
}
export async function forgetMemory(db:DB,id:string){await db.delete(memoryKey(id))}
export async function readMemory(db:DB,id:string,now=Date.now()):Promise<string[]>{
 return db.transaction(async tx=>{
  const k=memoryKey(id),m=await tx.get<Memory>(k);
  if(!m)return [];
  if(m.expiresAt<=now){await tx.delete(k);return []}
  return m.turns.filter(isSafeAiText).slice(-3);
 });
}
export async function rememberTurn(db:DB,id:string,text:string,now=Date.now()){
 if(!isSafeAiText(text)||text.length>120)return;
 await db.transaction(async tx=>{
  const k=memoryKey(id),m=await tx.get<Memory>(k);
  if(!m)return;
  if(m.expiresAt<=now){await tx.delete(k);return}
  await tx.put(k,{...m,turns:[...m.turns,text].slice(-3)});
 });
}
