import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {WebSocketClient} from '../node_modules/@whiskeysockets/baileys/lib/Socket/Client/websocket.js';
class FakeSocket extends EventTarget{
 readyState=1; sent=[];
 accept(){this.accepted=true}
 close(){this.readyState=3}
 send(data){this.sent.push(data)}
}
test('adapter accepts Upgrade, emits binary messages, sends and closes',async()=>{
 const old=globalThis.fetch;const socket=new FakeSocket();
 globalThis.fetch=async(url,options)=>{assert.equal(url.protocol,'https:');assert.equal(options.headers.get('Upgrade'),'websocket');return {status:101,webSocket:socket}};
 try{
  const client=new WebSocketClient(new URL('wss://web.whatsapp.com/ws/chat'),{connectTimeoutMs:1000});
  const opened=once(client,'open');client.connect();await opened;
  assert.equal(client.isOpen,true);assert.equal(socket.accepted,true);
  const received=once(client,'message');socket.dispatchEvent(new MessageEvent('message',{data:new Uint8Array([1,2,3]).buffer}));assert.deepEqual([...(await received)[0]],[1,2,3]);
  assert.equal(client.send(Buffer.from([4]),error=>assert.equal(error,undefined)),true);
  assert.deepEqual([...socket.sent[0]],[4]);await client.close();assert.equal(client.isClosed,true);
 }finally{globalThis.fetch=old}
});
test('adapter handles failed upgrade',async()=>{
 const old=globalThis.fetch;globalThis.fetch=async()=>({status:403});
 try{
  const client=new WebSocketClient(new URL('wss://web.whatsapp.com/ws/chat'),{connectTimeoutMs:1000});
  const failed=once(client,'error');client.connect();assert.match((await failed)[0].message,/403/);assert.equal(client.isClosed,true);
 }finally{globalThis.fetch=old}
});
test('accepted WebSocket never inherits handshake timeout',async()=>{
 const old=globalThis.fetch; const socket=new FakeSocket(); let signal;
 globalThis.fetch=async(_url,opts)=>{signal=opts.signal;return {status:101,webSocket:socket}};
 try{
  const client=new WebSocketClient(new URL('wss://web.whatsapp.com/ws/chat'),{connectTimeoutMs:20});
  const opened=once(client,'open');client.connect();await opened;
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(signal.aborted,false);assert.equal(client.isOpen,true);
  await client.close();assert.equal(client.isClosed,true);assert.equal(signal.aborted,false);
 }finally{globalThis.fetch=old}
});
test('pending handshake times out and emits error',async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async(_url,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 try{
  const client=new WebSocketClient(new URL('wss://web.whatsapp.com/ws/chat'),{connectTimeoutMs:15});
  const failed=once(client,'error');client.connect();assert.match((await failed)[0].message,/handshake timeout/);assert.equal(client.isClosed,true);
 }finally{globalThis.fetch=old}
});
test('intentional close cancels pending handshake without late open',async()=>{
 const old=globalThis.fetch;let signal,resolve;const socket=new FakeSocket();
 globalThis.fetch=async(_url,opts)=>{signal=opts.signal;return new Promise(r=>resolve=r)};
 try{
  const client=new WebSocketClient(new URL('wss://web.whatsapp.com/ws/chat'),{connectTimeoutMs:1000});
  let opened=false;client.on('open',()=>opened=true);client.connect();await client.close();
  assert.equal(signal.aborted,true);resolve({status:101,webSocket:socket});await new Promise(r=>setTimeout(r,5));
  assert.equal(opened,false);assert.equal(socket.readyState,3);assert.equal(client.isClosed,true);
 }finally{globalThis.fetch=old}
});
