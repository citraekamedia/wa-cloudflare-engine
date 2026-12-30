// Pure helpers; WhatsApp acknowledgements, not optimistic send() success.
export const STABLE_MS=60_000;
export const HANDSHAKE_MS=45_000;
export const WATCHDOG_MS=5*60_000;
export const MAX_RETRIES=6;
export const retryWait=(attempt:number,code?:number,random=Math.random())=>
 Math.round((code===515&&attempt===0?1000:Math.min(300_000,5000*2**Math.min(attempt,6)))*(1+0.2*random));
export type DeliveryState='pending'|'submitted'|'server_ack'|'delivered'|'read'|'played'|'failed'|'unknown';
export type Outgoing={id:string;phone:string;jid?:string;actor?:'bot'|'admin'|'order'|'followup'|'test'|'test';text?:string;format?:'text'|'media';createdAt:number;updatedAt:number;status:DeliveryState};
const rank:Record<DeliveryState,number>={pending:0,unknown:0,failed:0,submitted:1,server_ack:2,delivered:3,read:4,played:5};
export function advanceDelivery(current:DeliveryState,next:DeliveryState):DeliveryState{
 if(current==='failed'&&(next==='submitted'||next==='unknown'))return current;
 if(next==='failed'||next==='unknown')return rank[current]<2?next:current;
 return rank[next]>rank[current]?next:current;
}
export function statusFromAck(status:unknown):DeliveryState|undefined{
 switch(status){case 0:return 'failed';case 2:return 'server_ack';case 3:return 'delivered';case 4:return 'read';case 5:return 'played';default:return undefined}
}
const positive=(value:unknown)=>value!=null&&Number.isFinite(Number(value))&&Number(value)>0;
export function statusFromReceipt(receipt:{playedTimestamp?:unknown;readTimestamp?:unknown;receiptTimestamp?:unknown}):DeliveryState|undefined{
 return positive(receipt.playedTimestamp)?'played':positive(receipt.readTimestamp)?'read':positive(receipt.receiptTimestamp)?'delivered':undefined;
}
export function pnFromJid(jid:unknown):string|undefined{
 const match=typeof jid==='string'&&/^([1-9][0-9]{7,14})(?::\d+)?@s\.whatsapp\.net$/.exec(jid);
 return match?match[1]:undefined;
}
export function normalizeLid(jid:unknown):string|undefined{
 const match=typeof jid==='string'&&/^(\d+)(?::\d+)?@lid$/.exec(jid);
 return match?match[1]+'@lid':undefined;
}

// The linked account is distinct from the handoff recipient and test destination.
export function activeAdmin(status:string,user?:{id?:unknown;name?:unknown;phoneNumber?:unknown}|null){
 if(status!=='online'||!user)return null;
 const explicit=typeof user.phoneNumber==='string'?user.phoneNumber.trim().replace(/^\+/,''):'';
 const phone=pnFromJid(user.id)??pnFromJid(explicit)??(/^[1-9][0-9]{7,14}$/.test(explicit)?explicit:undefined);
 const name=typeof user.name==='string'?user.name.trim().slice(0,120):'';
 return {phone:phone??null,name:name||null};
}
