// Legacy AI text memory is retired in Free mode. Do not read, export or
// write raw chat snippets. Existing rows remain untouched until explicit LUPA CHAT.
import {key,type DB} from './commerce.ts';
export async function forgetMemory(db:DB,id:string){await db.delete(key('ai-memory',id))}
