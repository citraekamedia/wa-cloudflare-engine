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
