import {test} from 'node:test';
import assert from 'node:assert/strict';
import {retryWait,advanceDelivery,statusFromAck,statusFromReceipt,pnFromJid,normalizeLid,activeAdmin,STABLE_MS,HANDSHAKE_MS,MAX_RETRIES,type Outgoing} from '../src/stability.ts';
test('bounded retry uses jitter and quick first 515 restart',()=>{
 assert.equal(retryWait(0,515,0),1000);assert.equal(retryWait(0,428,0),5000);assert.equal(retryWait(1,428,.5),11000);
 assert.ok(retryWait(99,428,1)<=360000);assert.equal(MAX_RETRIES,6);assert.equal(STABLE_MS,60000);assert.ok(HANDSHAKE_MS>20000);
});
test('delivery distinguishes submit, server ack, recipient receipt and read',()=>{
 assert.equal(statusFromAck(1),undefined);assert.equal(statusFromAck(2),'server_ack');assert.equal(statusFromAck(3),'delivered');assert.equal(statusFromAck(4),'read');assert.equal(statusFromAck(5),'played');assert.equal(statusFromAck(0),'failed');
 assert.equal(statusFromReceipt({receiptTimestamp:1}),'delivered');assert.equal(statusFromReceipt({readTimestamp:2,receiptTimestamp:1}),'read');assert.equal(statusFromReceipt({playedTimestamp:3,readTimestamp:2}),'played');
 assert.equal(statusFromReceipt({receiptTimestamp:0}),undefined);
});
test('late optimistic send and duplicate receipts cannot downgrade confirmed delivery',()=>{
 assert.equal(advanceDelivery('read','submitted'),'read');assert.equal(advanceDelivery('delivered','server_ack'),'delivered');assert.equal(advanceDelivery('delivered','unknown'),'delivered');
 assert.equal(advanceDelivery('pending','unknown'),'unknown');assert.equal(advanceDelivery('unknown','delivered'),'delivered');assert.equal(advanceDelivery('failed','submitted'),'failed');assert.equal(advanceDelivery('server_ack','failed'),'server_ack');
});
test('LID is opaque identity and a valid PN is explicit WhatsApp phone JID only',()=>{
 assert.equal(normalizeLid('67452494975133:2@lid'),'67452494975133@lid');assert.equal(pnFromJid('67452494975133@lid'),undefined);
 assert.equal(pnFromJid('6281234567890:3@s.whatsapp.net'),'6281234567890');assert.equal(pnFromJid('6281234567890@g.us'),undefined);assert.equal(normalizeLid('6281234567890@s.whatsapp.net'),undefined);
});

test('admin identity uses active linked account, never an opaque LID or disconnected account',()=>{
 assert.deepEqual(activeAdmin('online',{id:'6281234567890:3@s.whatsapp.net',name:' Test Admin '}),{phone:'6281234567890',name:'Test Admin'});
 assert.deepEqual(activeAdmin('online',{id:'67452494975133@lid'}),{phone:null,name:null});
 assert.deepEqual(activeAdmin('online',{id:'67452494975133@lid',phoneNumber:'+6281234567890'}),{phone:'6281234567890',name:null});
 assert.equal(activeAdmin('offline',{id:'6281234567890@s.whatsapp.net'}),null);
 assert.equal(activeAdmin('online',undefined),null);
});

test('manual test sends are represented in the delivery actor model',()=>{
 const row:Outgoing={id:'test-id',phone:'6281234567890',actor:'test',createdAt:1,updatedAt:1,status:'pending'};
 assert.equal(row.actor,'test');
});
